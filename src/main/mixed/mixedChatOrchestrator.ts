import { randomUUID } from 'node:crypto'
import { DEFAULT_MODEL_BY_STUDIO, getBuiltinModel } from '@shared/modelCatalog'
import type {
  ChatMessageInput,
  ImageParams,
  MixedChatEvent,
  MixedChatMessage,
  MixedChatSession,
  MixedGenerationCard,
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

interface ActiveTurn {
  controller: AbortController
  runIds: Set<string>
}

export class MixedChatOrchestrator {
  private readonly store: MixedChatStore
  private readonly runOrchestrator: RunOrchestrator
  private readonly assetManager: AssetManager
  private readonly settingsStore?: SettingsStore
  private readonly listeners = new Set<(event: MixedChatEvent) => void>()
  private readonly activeTurns = new Map<string, ActiveTurn>()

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

  async delete(projectId: string, chatId: string) {
    this.cancelTurn(chatId)
    return this.store.delete(projectId, chatId)
  }

  cancelTurn(chatId: string): boolean {
    const active = this.activeTurns.get(chatId)
    if (!active) return false
    active.controller.abort()
    for (const runId of active.runIds) {
      this.runOrchestrator.cancelRun(runId)
    }
    this.activeTurns.delete(chatId)
    return true
  }

  async sendMessage(input: {
    projectId: string
    chatId: string
    text: string
    attachmentAssetIds?: string[]
    sparkModelId?: string
    reasoningEffort?: ReasoningEffort
  }): Promise<MixedChatSession> {
    this.cancelTurn(input.chatId)

    const session = await this.store.get(input.projectId, input.chatId)
    if (input.sparkModelId?.trim()) {
      session.sparkModelId = input.sparkModelId.trim()
    }

    const now = new Date().toISOString()
    const userMessage: MixedChatMessage = {
      id: randomUUID(),
      chatId: session.id,
      role: 'user',
      createdAt: now,
      text: input.text,
      ...(input.attachmentAssetIds?.length
        ? { attachmentAssetIds: [...input.attachmentAssetIds] }
        : {}),
      status: 'completed'
    }

    const assistantMessage: MixedChatMessage = {
      id: randomUUID(),
      chatId: session.id,
      role: 'assistant',
      createdAt: now,
      text: '',
      reasoningText: '',
      modelId: session.sparkModelId || DEFAULT_MODEL_BY_STUDIO.mixed,
      status: 'streaming'
    }

    // Auto-title on first user message
    if (session.messages.length === 0 && session.title === 'New Mixed Chat') {
      const cleaned = input.text.trim().replace(/\s+/g, ' ')
      if (cleaned) {
        session.title = cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned
      }
    }

    session.messages.push(userMessage, assistantMessage)
    const summary = await this.store.saveSession(session)
    this.emit({
      type: 'chat_updated',
      projectId: session.projectId,
      chatId: session.id,
      summary
    })

    const turn: ActiveTurn = {
      controller: new AbortController(),
      runIds: new Set()
    }
    this.activeTurns.set(session.id, turn)

    // Run async turn without blocking IPC return of updated session snapshot
    void this.runSparkTurn(
      session,
      assistantMessage,
      turn,
      input.attachmentAssetIds ?? [],
      input.reasoningEffort
    )

    return session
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
    turn: ActiveTurn,
    attachmentAssetIds: string[],
    reasoningEffort?: ReasoningEffort
  ): Promise<void> {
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
          systemPrompt,
          history: priorHistory
        },
        assets: resolvedInputs,
        signal: turn.controller.signal,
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

      const summary = await this.store.saveSession(session)
      this.emit({
        type: 'turn_completed',
        projectId: session.projectId,
        chatId: session.id,
        messageId: assistantMessage.id,
        message: { ...assistantMessage },
        summary
      })

      if (parsed.generations.length > 0 && !turn.controller.signal.aborted) {
        await this.executeGenerationDag(session, assistantMessage, parsed.generations, turn)
      }
    } catch (error) {
      const isCancelled =
        turn.controller.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      assistantMessage.status = isCancelled ? 'cancelled' : 'failed'
      const safeMsg = redactSecrets(error instanceof Error ? error.message : String(error))
      if (!isCancelled) {
        assistantMessage.error = { code: 'INTERNAL_ERROR', message: safeMsg }
      }
      await this.store.saveSession(session).catch(() => undefined)
      this.emit({
        type: 'turn_error',
        projectId: session.projectId,
        chatId: session.id,
        messageId: assistantMessage.id,
        message: { ...assistantMessage },
        error: assistantMessage.error
      })
    } finally {
      if (this.activeTurns.get(session.id) === turn) {
        this.activeTurns.delete(session.id)
      }
    }
  }

  private async executeGenerationDag(
    session: MixedChatSession,
    message: MixedChatMessage,
    cards: MixedGenerationCard[],
    turn: ActiveTurn
  ): Promise<void> {
    const cardById = new Map(cards.map((c) => [c.id, c]))
    const pending = new Set(cards.map((c) => c.id))
    const done = new Set<string>()
    const failed = new Set<string>()

    while (pending.size > 0 && !turn.controller.signal.aborted) {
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
          await this.persistAndEmitGeneration(session, message, card)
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

          const ok = await this.runSingleGeneration(session, message, card, turn)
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
    session: MixedChatSession,
    message: MixedChatMessage,
    card: MixedGenerationCard,
    turn?: ActiveTurn
  ): Promise<boolean> {
    const runId = randomUUID()
    card.runId = runId
    card.status = 'running'
    card.startedAt = new Date().toISOString()
    card.error = undefined
    turn?.runIds.add(runId)

    await this.persistAndEmitGeneration(session, message, card)

    const unsub = this.runOrchestrator.onStreamEvent((evt: RunStreamEvent) => {
      if (evt.runId !== runId) return
      if (evt.type === 'progress' && evt.progress !== undefined) {
        card.progress = evt.progress
        card.status = evt.status ?? card.status
        this.emit({
          type: 'generation_update',
          projectId: session.projectId,
          chatId: session.id,
          messageId: message.id,
          generationId: card.id,
          generation: { ...card }
        })
      } else if (evt.type === 'output_asset' && evt.asset) {
        if (!card.outputAssetIds.includes(evt.asset.id)) {
          card.outputAssetIds.push(evt.asset.id)
        }
        this.emit({
          type: 'generation_update',
          projectId: session.projectId,
          chatId: session.id,
          messageId: message.id,
          generationId: card.id,
          generation: { ...card }
        })
      }
    })

    try {
      const request = this.buildRunRequest(session.projectId, runId, card)
      let refinementCostUsd = 0
      if (request.prompt.trim().length > 0) {
        const targetStudio = studioModeForAction(card.action)
        const targetModel = getBuiltinModel(card.modelId)
        if (isNonReasoningTarget(targetStudio, targetModel)) {
          const settings = this.settingsStore ? await this.settingsStore.get() : undefined
          const projectAssets = await this.assetManager
            .listAssets(session.projectId)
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

          const reasoningModelId = session.sparkModelId?.trim() || DEFAULT_MODEL_BY_STUDIO.mixed
          const reasoningResult = await runReasoning(this.runOrchestrator.httpClient, {
            modelId: reasoningModelId,
            prompt: request.prompt,
            params: { systemPrompt },
            signal: turn?.controller.signal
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
      await this.persistAndEmitGeneration(session, message, card)
      return record.status === 'completed'
    } catch (error) {
      card.status = 'failed'
      card.error = {
        code: 'INTERNAL_ERROR',
        message: redactSecrets(error instanceof Error ? error.message : String(error))
      }
      card.completedAt = new Date().toISOString()
      await this.persistAndEmitGeneration(session, message, card)
      return false
    } finally {
      unsub()
      turn?.runIds.delete(runId)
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

    return base
  }

  private async persistAndEmitGeneration(
    session: MixedChatSession,
    message: MixedChatMessage,
    card: MixedGenerationCard
  ): Promise<void> {
    await this.store.saveSession(session).catch(() => undefined)
    this.emit({
      type: 'generation_update',
      projectId: session.projectId,
      chatId: session.id,
      messageId: message.id,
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
  }): Promise<MixedChatSession> {
    const session = await this.store.get(input.projectId, input.chatId)
    const target = session.messages.find((m) => m.id === input.messageId)
    if (!target) {
      throw new Error(`Message not found: ${input.messageId}`)
    }
    target.questionAnswers = input.answers
    target.questionsAnswered = true
    await this.store.saveSession(session)

    const summaryLines: string[] = []
    for (const q of target.questions ?? []) {
      const val = input.answers[q.id]
      if (val === undefined) continue
      const formatted = Array.isArray(val) ? val.join(', ') : val
      summaryLines.push(`- ${q.prompt}: ${formatted}`)
    }
    const answerText =
      summaryLines.length > 0
        ? `My answers:\n${summaryLines.join('\n')}`
        : `My answers: ${JSON.stringify(input.answers)}`

    return this.sendMessage({
      projectId: input.projectId,
      chatId: input.chatId,
      text: answerText,
      ...(input.sparkModelId ? { sparkModelId: input.sparkModelId } : {}),
      ...(input.reasoningEffort ? { reasoningEffort: input.reasoningEffort } : {})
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

    void this.runSingleGeneration(session, target, card)
    return session
  }
}
