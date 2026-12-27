import { randomUUID } from 'node:crypto'
import {
  clampRunRequestParamsForModel,
  DEFAULT_MODEL_BY_STUDIO,
  getBuiltinModel
} from '@shared/modelCatalog'
import type {
  AssetRef,
  ChatMessageInput,
  ImageParams,
  MixedChatEvent,
  MixedChatMessage,
  MixedChatSession,
  MixedChatSummary,
  MixedGenerationCard,
  RealtimePreseededHistoryItem,
  ReasoningEffort,
  RunRequest,
  RunStreamEvent,
  SegmentParams,
  VideoParams,
  VoiceParams
} from '@shared/types'
import { runReasoning } from '../api/reasoningApi'
import { calculateCostUsd } from '../pricing/costCalculator'
import {
  buildPromptRefinementSystemPrompt,
  isNonReasoningTarget,
  sanitizeRefinedPrompt
} from '../runs/promptRefiner'
import type { RunOrchestrator } from '../runs/runOrchestrator'
import { redactSecrets } from '../security/redact'
import type { SettingsStore } from '../storage/settingsStore'
import type { AssetManager } from '../workspace/assetManager'
import { MixedChatStore } from './mixedChatStore'
import {
  buildMixedSparkSystemPrompt,
  parseSparkActions,
  studioModeForAction
} from './sparkActionParser'

interface GenerationTask {
  controller: AbortController
  runIds: Set<string>
}

interface VoiceDelegationTracker {
  projectId: string
  mixedChatId?: string
  userDeltaBuffer: string
  lastCompletedUserTranscript: string | null
  pendingTranscriptWaiters: Array<{
    resolve: (text: string) => void
    timer: ReturnType<typeof setTimeout>
  }>
}

const DELEGATION_TRANSCRIPT_TIMEOUT_MS = 2500
const VOICE_USER_DEDUPE_WINDOW_MS = 15_000

const MAX_VOICE_HISTORY_MESSAGES = 20
const MAX_VOICE_HISTORY_CHARS = 8000

/**
 * Builds concise realtime voice instructions seeded with the active Mixed chat
 * session context, project assets, and recent conversation history.
 */
export function buildMixedVoiceInstructions(
  session: MixedChatSession,
  assets: AssetRef[],
  extraInstructions?: string
): string {
  const parts: string[] = [
    'You are Muse Realtime Voice assisting inside a Mixed Spark Chat session. Keep spoken responses natural, concise, and helpful.'
  ]

  if (session.systemPrompt?.trim()) {
    parts.push(`Session instructions:\n${session.systemPrompt.trim()}`)
  }

  if (assets.length > 0) {
    const assetLines = assets
      .slice(0, 20)
      .map((a) => `- ${a.filename} (${a.modality}, ${a.kind})`)
    parts.push(`Project assets available:\n${assetLines.join('\n')}`)
  }

  const historyLines: string[] = []
  let totalChars = 0
  const recentMessages = session.messages
    .filter((m) => m.role !== 'system' && Boolean(m.text?.trim()))
    .slice(-MAX_VOICE_HISTORY_MESSAGES)

  for (const msg of recentMessages) {
    const label = msg.role === 'user' ? 'User' : 'Assistant'
    const text = msg.text!.trim()
    const line = `${label}: ${text}`
    if (totalChars + line.length > MAX_VOICE_HISTORY_CHARS) {
      break
    }
    historyLines.push(line)
    totalChars += line.length
  }

  if (historyLines.length > 0) {
    parts.push(`Recent conversation history:\n${historyLines.join('\n')}`)
  }

  if (extraInstructions?.trim()) {
    parts.push(extraInstructions.trim())
  }

  return parts.join('\n\n')
}

/**
 * Extracts bounded conversation turns from a Mixed chat session for the
 * `session.preseeded_history` field of `muse-realtime-voice-1.0`.
 */
export function buildMixedVoicePreseededHistory(
  session: MixedChatSession
): RealtimePreseededHistoryItem[] {
  const history: RealtimePreseededHistoryItem[] = []
  let totalChars = 0
  const recentMessages = session.messages
    .filter((m) => m.role !== 'system' && Boolean(m.text?.trim()))
    .slice(-MAX_VOICE_HISTORY_MESSAGES)

  for (const msg of recentMessages) {
    const text = msg.text!.trim()
    if (totalChars + text.length > MAX_VOICE_HISTORY_CHARS) {
      break
    }
    history.push({
      role: msg.role === 'user' ? 'user' : 'assistant',
      text
    })
    totalChars += text.length
  }

  return history
}

export class MixedChatOrchestrator {
  private readonly store: MixedChatStore
  private readonly runOrchestrator: RunOrchestrator
  private readonly assetManager: AssetManager
  private readonly settingsStore?: SettingsStore
  private readonly listeners = new Set<(event: MixedChatEvent) => void>()
  private readonly activeSparkTurns = new Map<string, AbortController>()
  private readonly activeGenerationTasks = new Map<string, Set<GenerationTask>>()
  private readonly saveQueues = new Map<string, Promise<unknown>>()
  private readonly voiceTrackers = new Map<string, VoiceDelegationTracker>()

  constructor(deps: {
    store: MixedChatStore
    runOrchestrator: RunOrchestrator
    assetManager: AssetManager
    settingsStore?: SettingsStore
  }) {
    this.store = deps.store
    this.runOrchestrator = deps.runOrchestrator
    this.assetManager = deps.assetManager
    this.settingsStore = deps.settingsStore
    this.runOrchestrator.onStreamEvent((event) => {
      this.handleRunStreamEvent(event)
    })
  }

  onEvent(listener: (event: MixedChatEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(event: MixedChatEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch {
        // Ignore listener errors so one faulty consumer does not break orchestration.
      }
    }
  }

  async list(projectId: string) {
    return this.store.list(projectId)
  }

  async get(projectId: string, chatId: string) {
    return this.store.get(projectId, chatId)
  }

  async create(input: {
    projectId: string
    title?: string
    sparkModelId?: string
    systemPrompt?: string
  }) {
    const session = await this.store.create(input)
    const summary = (await this.store.list(input.projectId)).find((c) => c.id === session.id)
    if (summary) {
      this.emit({
        type: 'chat_updated',
        projectId: input.projectId,
        chatId: session.id,
        summary
      })
    }
    return session
  }

  async rename(projectId: string, chatId: string, title: string) {
    const summary = await this.store.rename(projectId, chatId, title)
    this.emit({
      type: 'chat_updated',
      projectId,
      chatId,
      summary
    })
    return summary
  }

  private updateSession(
    projectId: string,
    chatId: string,
    mutate: (session: MixedChatSession) => void
  ): Promise<{ session: MixedChatSession; summary: MixedChatSummary }> {
    const prev = this.saveQueues.get(chatId) ?? Promise.resolve()
    const next = prev.then(async () => {
      const latest = await this.store.get(projectId, chatId)
      mutate(latest)
      const summary = await this.store.saveSession(latest)
      return { session: latest, summary }
    })
    this.saveQueues.set(
      chatId,
      next.catch(() => undefined)
    )
    return next
  }

  private registerGenerationTask(chatId: string, task: GenerationTask): void {
    let tasks = this.activeGenerationTasks.get(chatId)
    if (!tasks) {
      tasks = new Set()
      this.activeGenerationTasks.set(chatId, tasks)
    }
    tasks.add(task)
  }

  private unregisterGenerationTask(chatId: string, task: GenerationTask): void {
    const tasks = this.activeGenerationTasks.get(chatId)
    if (!tasks) return
    tasks.delete(task)
    if (tasks.size === 0) {
      this.activeGenerationTasks.delete(chatId)
    }
  }

  async delete(projectId: string, chatId: string) {
    this.cancelAllForChat(chatId)
    return this.store.delete(projectId, chatId)
  }

  cancelTurn(chatId: string, includeGenerations = false): boolean {
    let cancelled = false
    const controller = this.activeSparkTurns.get(chatId)
    if (controller) {
      controller.abort()
      this.activeSparkTurns.delete(chatId)
      cancelled = true
    }
    if (includeGenerations) {
      const tasks = this.activeGenerationTasks.get(chatId)
      if (tasks) {
        for (const task of tasks) {
          task.controller.abort()
          for (const runId of task.runIds) {
            this.runOrchestrator.cancelRun(runId)
          }
        }
        this.activeGenerationTasks.delete(chatId)
        cancelled = true
      }
    }
    return cancelled
  }

  private cancelAllForChat(chatId: string): void {
    this.cancelTurn(chatId)
    const tasks = this.activeGenerationTasks.get(chatId)
    if (tasks) {
      for (const task of tasks) {
        task.controller.abort()
        for (const runId of task.runIds) {
          this.runOrchestrator.cancelRun(runId)
        }
      }
      this.activeGenerationTasks.delete(chatId)
    }
    this.saveQueues.delete(chatId)
  }

  async sendMessage(input: {
    projectId: string
    chatId: string
    text: string
    attachmentAssetIds?: string[]
    sparkModelId?: string
    reasoningEffort?: ReasoningEffort
    temperature?: number
    maxTokens?: number
  }): Promise<MixedChatSession> {
    this.cancelTurn(input.chatId)

    const now = new Date().toISOString()
    const userMessage: MixedChatMessage = {
      id: randomUUID(),
      chatId: input.chatId,
      role: 'user',
      createdAt: now,
      text: input.text,
      ...(input.attachmentAssetIds?.length
        ? { attachmentAssetIds: [...input.attachmentAssetIds] }
        : {}),
      status: 'completed'
    }

    let assistantMessage!: MixedChatMessage
    const { session, summary } = await this.updateSession(
      input.projectId,
      input.chatId,
      (latest) => {
        if (input.sparkModelId?.trim()) {
          latest.sparkModelId = input.sparkModelId.trim()
        }

        assistantMessage = {
          id: randomUUID(),
          chatId: latest.id,
          role: 'assistant',
          createdAt: now,
          text: '',
          reasoningText: '',
          modelId: latest.sparkModelId || DEFAULT_MODEL_BY_STUDIO.mixed,
          status: 'streaming'
        }

        // Auto-title on first user message
        if (latest.messages.length === 0 && latest.title === 'New Mixed Chat') {
          const cleaned = input.text.trim().replace(/\s+/g, ' ')
          if (cleaned) {
            latest.title = cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned
          }
        }

        latest.messages.push(userMessage, assistantMessage)
      }
    )

    this.emit({
      type: 'chat_updated',
      projectId: session.projectId,
      chatId: session.id,
      summary
    })

    const sparkController = new AbortController()
    this.activeSparkTurns.set(session.id, sparkController)

    // Run async turn without blocking IPC return of updated session snapshot
    void this.runSparkTurn(
      session,
      assistantMessage,
      sparkController,
      input.attachmentAssetIds ?? [],
      input.reasoningEffort,
      input.temperature,
      input.maxTokens
    )

    return session
  }

  /**
   * Appends a completed user or assistant voice transcript turn to a Mixed chat
   * session and emits `chat_updated` to listeners.
   */
  async appendVoiceTurn(input: {
    projectId: string
    chatId: string
    role: 'user' | 'assistant'
    text: string
    modelId?: string
  }): Promise<MixedChatSession> {
    const now = new Date().toISOString()
    const nowMs = Date.now()
    const trimmedText = input.text.trim()
    const voiceMessage: MixedChatMessage = {
      id: randomUUID(),
      chatId: input.chatId,
      role: input.role,
      createdAt: now,
      text: trimmedText,
      modelId:
        input.modelId?.trim() ||
        (input.role === 'assistant' ? 'muse-realtime-voice-1.0' : undefined),
      status: 'completed'
    }

    let deduped = false
    const { session, summary } = await this.updateSession(
      input.projectId,
      input.chatId,
      (latest) => {
        if (input.role === 'user' && this.hasRecentUserMessage(latest, trimmedText, nowMs)) {
          deduped = true
          return
        }
        if (
          input.role === 'user' &&
          latest.messages.length === 0 &&
          latest.title === 'New Mixed Chat'
        ) {
          const cleaned = trimmedText.replace(/\s+/g, ' ')
          if (cleaned) {
            latest.title = cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned
          }
        }
        latest.messages.push(voiceMessage)
      }
    )

    if (!deduped) {
      this.emit({
        type: 'chat_updated',
        projectId: session.projectId,
        chatId: session.id,
        message: voiceMessage,
        summary
      })
    }

    return session
  }

  private hasRecentUserMessage(
    session: MixedChatSession,
    trimmedText: string,
    nowMs: number
  ): boolean {
    const recentSlice = session.messages.slice(-2)
    return recentSlice.some((m) => {
      if (m.role !== 'user' || m.text?.trim() !== trimmedText) return false
      const createdMs = Date.parse(m.createdAt)
      return Number.isNaN(createdMs) || nowMs - createdMs <= VOICE_USER_DEDUPE_WINDOW_MS
    })
  }

  private getOrCreateVoiceTracker(
    sessionId: string,
    projectId: string,
    mixedChatId?: string
  ): VoiceDelegationTracker {
    let tracker = this.voiceTrackers.get(sessionId)
    if (!tracker) {
      tracker = {
        projectId,
        mixedChatId,
        userDeltaBuffer: '',
        lastCompletedUserTranscript: null,
        pendingTranscriptWaiters: []
      }
      this.voiceTrackers.set(sessionId, tracker)
    } else if (mixedChatId && !tracker.mixedChatId) {
      tracker.mixedChatId = mixedChatId
    }
    return tracker
  }

  private handleRunStreamEvent(event: RunStreamEvent): void {
    if (event.studioMode !== 'voice' || !event.sessionId) return
    const sessionId = event.sessionId

    if (event.type === 'realtime_interrupted') {
      const tracker = this.voiceTrackers.get(sessionId)
      if (tracker) {
        tracker.lastCompletedUserTranscript = null
        if (tracker.pendingTranscriptWaiters.length === 0) {
          tracker.userDeltaBuffer = ''
        }
      }
      return
    }

    if (event.type === 'realtime_transcript') {
      if (event.speaker?.toLowerCase() !== 'user') return
      const tracker = this.getOrCreateVoiceTracker(sessionId, event.projectId, event.mixedChatId)

      if (event.isFinal) {
        const completedText = (event.delta ?? '').trim()
        if (tracker.pendingTranscriptWaiters.length > 0) {
          const waiter = tracker.pendingTranscriptWaiters.shift()!
          clearTimeout(waiter.timer)
          const resolved = completedText || tracker.userDeltaBuffer.trim()
          tracker.userDeltaBuffer = ''
          tracker.lastCompletedUserTranscript = null
          waiter.resolve(resolved)
        } else {
          tracker.lastCompletedUserTranscript = completedText
          tracker.userDeltaBuffer = ''
        }
      } else if (event.delta) {
        if (tracker.lastCompletedUserTranscript !== null) {
          tracker.lastCompletedUserTranscript = null
        }
        tracker.userDeltaBuffer += event.delta
      }
      return
    }

    if (event.type === 'realtime_delegation' && event.delegationId && event.mixedChatId) {
      this.getOrCreateVoiceTracker(sessionId, event.projectId, event.mixedChatId)
      void this.handleRealtimeDelegation({
        sessionId,
        projectId: event.projectId,
        chatId: event.mixedChatId,
        delegationId: event.delegationId
      })
      return
    }

    if (
      (event.type === 'realtime_state' && event.status === 'completed') ||
      event.type === 'completed' ||
      event.type === 'error'
    ) {
      const tracker = this.voiceTrackers.get(sessionId)
      if (tracker) {
        while (tracker.pendingTranscriptWaiters.length > 0) {
          const waiter = tracker.pendingTranscriptWaiters.shift()!
          clearTimeout(waiter.timer)
          waiter.resolve(tracker.userDeltaBuffer.trim())
        }
        this.voiceTrackers.delete(sessionId)
      }
    }
  }

  private captureDelegatedUserTranscript(
    sessionId: string,
    projectId: string,
    mixedChatId: string
  ): Promise<string> {
    const tracker = this.getOrCreateVoiceTracker(sessionId, projectId, mixedChatId)
    if (tracker.lastCompletedUserTranscript) {
      const text = tracker.lastCompletedUserTranscript
      tracker.lastCompletedUserTranscript = null
      tracker.userDeltaBuffer = ''
      return Promise.resolve(text)
    }

    return new Promise<string>((resolve) => {
      const timer = setTimeout(() => {
        const idx = tracker.pendingTranscriptWaiters.findIndex((w) => w.timer === timer)
        if (idx >= 0) {
          tracker.pendingTranscriptWaiters.splice(idx, 1)
        }
        const fallback = tracker.userDeltaBuffer.trim()
        tracker.userDeltaBuffer = ''
        resolve(fallback)
      }, DELEGATION_TRANSCRIPT_TIMEOUT_MS)
      tracker.pendingTranscriptWaiters.push({ resolve, timer })
    })
  }

  private async handleRealtimeDelegation(input: {
    sessionId: string
    projectId: string
    chatId: string
    delegationId: string
  }): Promise<void> {
    try {
      const spokenText = (
        await this.captureDelegatedUserTranscript(input.sessionId, input.projectId, input.chatId)
      ).trim()

      if (!spokenText) {
        if (this.runOrchestrator.realtimeManager.hasSession(input.sessionId)) {
          this.runOrchestrator.realtimeManager.sendDelegationOutput(
            input.sessionId,
            input.delegationId,
            'No spoken request was captured to delegate.'
          )
        }
        return
      }

      const result = await this.executeDelegatedTurn({
        projectId: input.projectId,
        chatId: input.chatId,
        text: spokenText
      })

      if (this.runOrchestrator.realtimeManager.hasSession(input.sessionId)) {
        const summaryText = this.formatDelegationOutput(
          result.assistantMessage,
          result.generations
        )
        this.runOrchestrator.realtimeManager.sendDelegationOutput(
          input.sessionId,
          input.delegationId,
          summaryText
        )
      }
    } catch (error) {
      if (this.runOrchestrator.realtimeManager.hasSession(input.sessionId)) {
        const safeMsg = redactSecrets(error instanceof Error ? error.message : String(error))
        this.runOrchestrator.realtimeManager.sendDelegationOutput(
          input.sessionId,
          input.delegationId,
          `Delegated Mixed turn failed: ${safeMsg}`
        )
      }
    }
  }

  private formatDelegationOutput(
    assistantMessage: MixedChatMessage,
    generations: MixedGenerationCard[]
  ): string {
    const parts: string[] = []
    const replyText = assistantMessage.text?.trim()
    if (replyText) {
      parts.push(replyText)
    }
    if (generations.length > 0) {
      const lines = generations.map((g) => {
        if (g.status === 'completed') {
          const count = g.outputAssetIds.length
          return `- ${g.action} (${g.modelId}): completed (${count} output asset${count === 1 ? '' : 's'})`
        }
        const errMsg = g.error?.message ? `: ${g.error.message}` : ''
        return `- ${g.action} (${g.modelId}): ${g.status}${errMsg}`
      })
      parts.push(`Executed actions:\n${lines.join('\n')}`)
    }
    if (assistantMessage.status === 'failed' && assistantMessage.error?.message) {
      parts.push(`Error: ${assistantMessage.error.message}`)
    }
    return parts.join('\n\n').trim() || 'Delegated Mixed turn completed.'
  }

  /**
   * Executes a delegated Mixed Spark turn (including any triggered generation
   * DAG tasks) independently of the realtime WebSocket lifetime, avoiding
   * duplicate user bubbles if the voice transcript was already appended.
   */
  async executeDelegatedTurn(input: {
    projectId: string
    chatId: string
    text: string
  }): Promise<{ assistantMessage: MixedChatMessage; generations: MixedGenerationCard[] }> {
    this.cancelTurn(input.chatId)

    const now = new Date().toISOString()
    const nowMs = Date.now()
    const trimmedText = input.text.trim()

    let addedUserMessage: MixedChatMessage | undefined
    let assistantMessage!: MixedChatMessage

    const { session, summary } = await this.updateSession(
      input.projectId,
      input.chatId,
      (latest) => {
        assistantMessage = {
          id: randomUUID(),
          chatId: latest.id,
          role: 'assistant',
          createdAt: now,
          text: '',
          reasoningText: '',
          modelId: latest.sparkModelId || DEFAULT_MODEL_BY_STUDIO.mixed,
          status: 'streaming'
        }

        if (!this.hasRecentUserMessage(latest, trimmedText, nowMs)) {
          addedUserMessage = {
            id: randomUUID(),
            chatId: input.chatId,
            role: 'user',
            createdAt: now,
            text: trimmedText,
            status: 'completed'
          }
          if (latest.messages.length === 0 && latest.title === 'New Mixed Chat') {
            const cleaned = trimmedText.replace(/\s+/g, ' ')
            if (cleaned) {
              latest.title = cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned
            }
          }
          latest.messages.push(addedUserMessage)
        }

        latest.messages.push(assistantMessage)
      }
    )

    this.emit({
      type: 'chat_updated',
      projectId: session.projectId,
      chatId: session.id,
      ...(addedUserMessage ? { message: addedUserMessage } : {}),
      summary
    })

    const sparkController = new AbortController()
    this.activeSparkTurns.set(session.id, sparkController)

    const turnResult = await this.runSparkTurn(
      session,
      assistantMessage,
      sparkController,
      []
    )
    if (turnResult.generationPromise) {
      await turnResult.generationPromise
    }
    return {
      assistantMessage: turnResult.assistantMessage,
      generations: turnResult.generations
    }
  }

  private buildHistory(session: MixedChatSession, excludeMessageId: string): ChatMessageInput[] {
    const history: ChatMessageInput[] = []
    for (const msg of session.messages) {
      if (msg.id === excludeMessageId) continue
      if (msg.role === 'system') continue
      const content = msg.text?.trim()
      if (!content) continue
      history.push({ role: msg.role, content })
    }
    return history
  }

  private async runSparkTurn(
    session: MixedChatSession,
    assistantMessage: MixedChatMessage,
    sparkController: AbortController,
    attachmentAssetIds: string[],
    reasoningEffort?: ReasoningEffort,
    temperature?: number,
    maxTokens?: number
  ): Promise<{
    assistantMessage: MixedChatMessage
    generations: MixedGenerationCard[]
    generationPromise?: Promise<void>
  }> {
    let pendingGenerations: MixedGenerationCard[] = []
    let sparkCompleted = false

    try {
      const assets = await this.assetManager.listAssets(session.projectId).catch(() => [])
      const settings = this.settingsStore ? await this.settingsStore.get() : undefined
      const systemPrompt = buildMixedSparkSystemPrompt({
        customSystemPrompt: session.systemPrompt,
        assets,
        customPrompts: settings?.customPrompts
      })

      const history = this.buildHistory(session, assistantMessage.id)
      const lastUserText = history.length > 0 ? history[history.length - 1].content : ''
      const priorHistory = history.slice(0, -1)

      const resolvedInputs = []
      for (const id of attachmentAssetIds) {
        try {
          resolvedInputs.push(await this.assetManager.resolveAssetAbsolutePath(session.projectId, id))
        } catch {
          // Skip missing attachment safely
        }
      }

      const result = await runReasoning(this.runOrchestrator.httpClient, {
        modelId: assistantMessage.modelId || DEFAULT_MODEL_BY_STUDIO.mixed,
        prompt: lastUserText,
        params: {
          endpoint: 'responses',
          ...(reasoningEffort ? { reasoningEffort } : {}),
          ...(temperature !== undefined ? { temperature } : {}),
          ...(maxTokens !== undefined ? { maxTokens } : {}),
          systemPrompt,
          history: priorHistory
        },
        assets: resolvedInputs,
        signal: sparkController.signal,
        onTextDelta: (delta) => {
          assistantMessage.text = (assistantMessage.text ?? '') + delta
          this.emit({
            type: 'assistant_delta',
            projectId: session.projectId,
            chatId: session.id,
            messageId: assistantMessage.id,
            delta
          })
        },
        onReasoningDelta: (delta) => {
          assistantMessage.reasoningText = (assistantMessage.reasoningText ?? '') + delta
          this.emit({
            type: 'reasoning_delta',
            projectId: session.projectId,
            chatId: session.id,
            messageId: assistantMessage.id,
            delta
          })
        }
      })

      const parsed = parseSparkActions(result.text)
      assistantMessage.text = parsed.displayText
      assistantMessage.reasoningText = result.reasoningText || undefined
      assistantMessage.usage = result.usage
      assistantMessage.costUsd = calculateCostUsd(
        assistantMessage.modelId || DEFAULT_MODEL_BY_STUDIO.mixed,
        result.usage
      )
      assistantMessage.status = 'completed'

      if (parsed.questions.length > 0) {
        assistantMessage.questions = parsed.questions
        this.emit({
          type: 'questions_ready',
          projectId: session.projectId,
          chatId: session.id,
          messageId: assistantMessage.id,
          questions: parsed.questions
        })
      }

      if (parsed.generations.length > 0) {
        assistantMessage.generations = parsed.generations
        pendingGenerations = parsed.generations
        for (const gen of parsed.generations) {
          this.emit({
            type: 'generation_added',
            projectId: session.projectId,
            chatId: session.id,
            messageId: assistantMessage.id,
            generationId: gen.id,
            generation: { ...gen }
          })
        }
      }

      const { summary } = await this.updateSession(session.projectId, session.id, (latest) => {
        const target = latest.messages.find((m) => m.id === assistantMessage.id)
        if (target) {
          Object.assign(target, assistantMessage)
        }
      })
      sparkCompleted = true
      this.emit({
        type: 'turn_completed',
        projectId: session.projectId,
        chatId: session.id,
        messageId: assistantMessage.id,
        message: { ...assistantMessage },
        summary
      })
    } catch (error) {
      const isCancelled =
        sparkController.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      assistantMessage.status = isCancelled ? 'cancelled' : 'failed'
      const safeMsg = redactSecrets(error instanceof Error ? error.message : String(error))
      if (!isCancelled) {
        assistantMessage.error = { code: 'INTERNAL_ERROR', message: safeMsg }
      }
      await this.updateSession(session.projectId, session.id, (latest) => {
        const target = latest.messages.find((m) => m.id === assistantMessage.id)
        if (target) {
          Object.assign(target, assistantMessage)
        }
      }).catch(() => undefined)
      this.emit({
        type: 'turn_error',
        projectId: session.projectId,
        chatId: session.id,
        messageId: assistantMessage.id,
        message: { ...assistantMessage },
        error: assistantMessage.error
      })
    } finally {
      if (this.activeSparkTurns.get(session.id) === sparkController) {
        this.activeSparkTurns.delete(session.id)
      }
    }

    let generationPromise: Promise<void> | undefined
    if (sparkCompleted && pendingGenerations.length > 0 && !sparkController.signal.aborted) {
      const genTask: GenerationTask = {
        controller: new AbortController(),
        runIds: new Set()
      }
      this.registerGenerationTask(session.id, genTask)
      generationPromise = this.runGenerationDagTask(
        session.projectId,
        session.id,
        session.sparkModelId,
        assistantMessage.id,
        pendingGenerations,
        genTask,
        reasoningEffort
      )
    }

    return {
      assistantMessage,
      generations: pendingGenerations,
      generationPromise
    }
  }

  private async runGenerationDagTask(
    projectId: string,
    chatId: string,
    sparkModelId: string,
    messageId: string,
    cards: MixedGenerationCard[],
    genTask: GenerationTask,
    reasoningEffort?: ReasoningEffort
  ): Promise<void> {
    try {
      await this.executeGenerationDag(
        projectId,
        chatId,
        sparkModelId,
        messageId,
        cards,
        genTask,
        reasoningEffort
      )
    } finally {
      this.unregisterGenerationTask(chatId, genTask)
    }
  }

  private async executeGenerationDag(
    projectId: string,
    chatId: string,
    sparkModelId: string,
    messageId: string,
    cards: MixedGenerationCard[],
    genTask: GenerationTask,
    reasoningEffort?: ReasoningEffort
  ): Promise<void> {
    const cardById = new Map(cards.map((c) => [c.id, c]))
    const pending = new Set(cards.map((c) => c.id))
    const done = new Set<string>()
    const failed = new Set<string>()

    while (pending.size > 0 && !genTask.controller.signal.aborted) {
      const ready: MixedGenerationCard[] = []
      for (const id of pending) {
        const card = cardById.get(id)
        if (!card) {
          pending.delete(id)
          continue
        }
        const deps = card.dependsOn ?? []
        if (deps.some((d) => failed.has(d))) {
          card.status = 'failed'
          card.error = {
            code: 'VALIDATION_ERROR',
            message: 'Skipped because a prerequisite generation failed.'
          }
          pending.delete(id)
          failed.add(id)
          await this.persistAndEmitGeneration(projectId, chatId, messageId, card)
          continue
        }
        if (deps.every((d) => done.has(d))) {
          ready.push(card)
        }
      }

      if (ready.length === 0) break

      await Promise.all(
        ready.map(async (card) => {
          pending.delete(card.id)
          for (const depId of card.dependsOn ?? []) {
            const parent = cardById.get(depId)
            if (parent) {
              for (const assetId of parent.outputAssetIds) {
                if (!card.inputAssetIds.includes(assetId)) {
                  card.inputAssetIds.push(assetId)
                }
              }
            }
          }

          const ok = await this.runSingleGeneration(
            projectId,
            chatId,
            sparkModelId,
            messageId,
            card,
            genTask,
            reasoningEffort
          )
          if (ok) {
            done.add(card.id)
          } else {
            failed.add(card.id)
          }
        })
      )
    }
  }

  private async runSingleGeneration(
    projectId: string,
    chatId: string,
    sparkModelId: string,
    messageId: string,
    card: MixedGenerationCard,
    genTask?: GenerationTask,
    reasoningEffort?: ReasoningEffort
  ): Promise<boolean> {
    const runId = randomUUID()
    card.runId = runId
    card.status = 'running'
    card.startedAt = new Date().toISOString()
    card.error = undefined
    genTask?.runIds.add(runId)

    await this.persistAndEmitGeneration(projectId, chatId, messageId, card)

    const unsub = this.runOrchestrator.onStreamEvent((evt: RunStreamEvent) => {
      if (evt.runId !== runId) return
      if (evt.type === 'progress' && evt.progress !== undefined) {
        card.progress = evt.progress
        card.status = evt.status ?? card.status
        this.emit({
          type: 'generation_update',
          projectId,
          chatId,
          messageId,
          generationId: card.id,
          generation: { ...card }
        })
      } else if (evt.type === 'output_asset' && evt.asset) {
        if (!card.outputAssetIds.includes(evt.asset.id)) {
          card.outputAssetIds.push(evt.asset.id)
        }
        this.emit({
          type: 'generation_update',
          projectId,
          chatId,
          messageId,
          generationId: card.id,
          generation: { ...card }
        })
      }
    })

    try {
      const request = this.buildRunRequest(projectId, runId, card)
      let refinementCostUsd = 0
      if (request.prompt.trim().length > 0) {
        const targetStudio = studioModeForAction(card.action)
        const targetModel = getBuiltinModel(card.modelId)
        if (isNonReasoningTarget(targetStudio, targetModel)) {
          const settings = this.settingsStore ? await this.settingsStore.get() : undefined
          const projectAssets = await this.assetManager
            .listAssets(projectId)
            .catch(() => [])
          const inputAssetNames = card.inputAssetIds
            .map((id) => projectAssets.find((a) => a.id === id)?.filename)
            .filter((name): name is string => Boolean(name))

          const systemPrompt = buildPromptRefinementSystemPrompt({
            studioMode: targetStudio,
            targetModelId: card.modelId,
            targetModel,
            request,
            userPrompt: request.prompt,
            inputAssetCount: card.inputAssetIds.length,
            inputAssetNames,
            customPrompts: settings?.customPrompts
          })

          const reasoningModelId = sparkModelId?.trim() || DEFAULT_MODEL_BY_STUDIO.mixed
          const reasoningResult = await runReasoning(this.runOrchestrator.httpClient, {
            modelId: reasoningModelId,
            prompt: request.prompt,
            params: {
              systemPrompt,
              ...(reasoningEffort ? { reasoningEffort } : {})
            },
            signal: genTask?.controller.signal
          })

          const cleanedPrompt = sanitizeRefinedPrompt(reasoningResult.text)
          if (cleanedPrompt) {
            request.prompt = cleanedPrompt
          }
          refinementCostUsd = calculateCostUsd(reasoningModelId, reasoningResult.usage)
        }
      }

      const record = await this.runOrchestrator.executeRun(request)
      card.status = record.status
      card.outputAssetIds = [...record.outputAssetIds]
      card.costUsd =
        record.costUsd !== undefined || refinementCostUsd > 0
          ? (record.costUsd ?? 0) + refinementCostUsd
          : undefined
      card.error = record.error
      card.progress = record.status === 'completed' ? 100 : card.progress
      card.completedAt = new Date().toISOString()
      await this.persistAndEmitGeneration(projectId, chatId, messageId, card)
      return record.status === 'completed'
    } catch (error) {
      card.status = 'failed'
      card.error = {
        code: 'INTERNAL_ERROR',
        message: redactSecrets(error instanceof Error ? error.message : String(error))
      }
      card.completedAt = new Date().toISOString()
      await this.persistAndEmitGeneration(projectId, chatId, messageId, card)
      return false
    } finally {
      unsub()
      genTask?.runIds.delete(runId)
    }
  }

  private buildRunRequest(
    projectId: string,
    runId: string,
    card: MixedGenerationCard
  ): RunRequest {
    const base: RunRequest = {
      runId,
      projectId,
      studioMode: card.studioMode,
      modelId: card.modelId,
      prompt: card.prompt,
      inputAssetIds: [...card.inputAssetIds]
    }

    if (card.action === 'image_generate' || card.action === 'image_edit') {
      base.image = {
        ...(card.params as ImageParams | undefined),
        mode: card.action === 'image_edit' ? 'edit' : 'generate'
      }
    } else if (card.action === 'video_generate' || card.action === 'video_extend') {
      base.video = {
        ...(card.params as VideoParams | undefined),
        mode: card.action === 'video_extend' ? 'extend' : 'generate',
        ...(card.action === 'video_extend' && card.inputAssetIds[0]
          ? { extendFromAssetId: card.inputAssetIds[0] }
          : {})
      }
    } else if (card.action === 'voice_transcribe') {
      base.voice = card.params as VoiceParams | undefined
    } else if (card.action === 'segment') {
      base.segment = card.params as SegmentParams | undefined
    }

    const targetModel = getBuiltinModel(card.modelId)
    return clampRunRequestParamsForModel(base, targetModel)
  }

  private async persistAndEmitGeneration(
    projectId: string,
    chatId: string,
    messageId: string,
    card: MixedGenerationCard
  ): Promise<void> {
    await this.updateSession(projectId, chatId, (latest) => {
      const msg = latest.messages.find((m) => m.id === messageId)
      if (!msg?.generations) return
      const idx = msg.generations.findIndex((g) => g.id === card.id)
      if (idx >= 0) {
        msg.generations[idx] = { ...card }
      }
    }).catch(() => undefined)
    this.emit({
      type: 'generation_update',
      projectId,
      chatId,
      messageId,
      generationId: card.id,
      generation: { ...card }
    })
  }

  async answerQuestions(input: {
    projectId: string
    chatId: string
    messageId: string
    answers: Record<string, string | string[]>
    sparkModelId?: string
    reasoningEffort?: ReasoningEffort
    temperature?: number
    maxTokens?: number
  }): Promise<MixedChatSession> {
    let summaryLines: string[] = []
    await this.updateSession(input.projectId, input.chatId, (latest) => {
      const target = latest.messages.find((m) => m.id === input.messageId)
      if (!target) {
        throw new Error(`Message not found: ${input.messageId}`)
      }
      target.questionAnswers = input.answers
      target.questionsAnswered = true

      summaryLines = []
      for (const q of target.questions ?? []) {
        const val = input.answers[q.id]
        if (val === undefined) continue
        const formatted = Array.isArray(val) ? val.join(', ') : val
        summaryLines.push(`- ${q.prompt}: ${formatted}`)
      }
    })

    const answerText =
      summaryLines.length > 0
        ? `My answers:\n${summaryLines.join('\n')}`
        : `My answers: ${JSON.stringify(input.answers)}`

    return this.sendMessage({
      projectId: input.projectId,
      chatId: input.chatId,
      text: answerText,
      ...(input.sparkModelId ? { sparkModelId: input.sparkModelId } : {}),
      ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {}),
      ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
      ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {})
    })
  }

  async retryGeneration(input: {
    projectId: string
    chatId: string
    messageId: string
    generationId: string
  }): Promise<MixedChatSession> {
    const session = await this.store.get(input.projectId, input.chatId)
    const target = session.messages.find((m) => m.id === input.messageId)
    const card = target?.generations?.find((g) => g.id === input.generationId)
    if (!target || !card) {
      throw new Error(`Generation not found: ${input.generationId}`)
    }

    card.outputAssetIds = []
    card.progress = undefined
    card.error = undefined

    const genTask: GenerationTask = {
      controller: new AbortController(),
      runIds: new Set()
    }
    this.registerGenerationTask(session.id, genTask)
    void this.runSingleGeneration(
      session.projectId,
      session.id,
      session.sparkModelId,
      target.id,
      card,
      genTask
    ).finally(() => {
      this.unregisterGenerationTask(session.id, genTask)
    })
    return session
  }
}
