import { create } from 'zustand'
import { removeReferenceFromPrompt } from '@shared/videoReferenceTags'
import {
  BUILTIN_MODEL_CATALOG,
  DEFAULT_MODEL_BY_STUDIO,
  DEFAULT_SUBFOLDER_BY_STUDIO,
  clampRunRequestParamsForModel,
  getBuiltinModel
} from '@shared/modelCatalog'
import type { InternalPromptId, InternalPromptInfo } from '@shared/internalPrompts'
import type {
  ApiKeyStatus,
  ApiStatusInfo,
  AppSettings,
  AssetRef,
  ConnectionTestResult,
  ImageParams,
  MixedChatEvent,
  MixedChatMessage,
  MixedChatSession,
  MixedChatSummary,
  ModelInfo,
  ProjectSummary,
  ReasoningParams,
  RunRecord,
  RunRequest,
  RunStreamEvent,
  SegmentParams,
  StudioMode,
  ThemeMode,
  UpdateStatus,
  UsageLedgerEntry,
  UsageSummary,
  UsageTotals,
  VideoParams,
  VoiceParams,
  WorkspaceProjectItem
} from '@shared/types'
import { mergeRealtimeTranscript, type RealtimeTranscriptLine } from '@shared/realtimeTranscript'

export type { RealtimeTranscriptLine }

export type RealtimeAudioChunkListener = (chunk: {
  audioBase64: string
  mimeType?: string
  sessionId?: string
}) => void

export type RealtimeInterruptedListener = (info: { sessionId?: string }) => void

const realtimeAudioListeners = new Set<RealtimeAudioChunkListener>()
const realtimeInterruptedListeners = new Set<RealtimeInterruptedListener>()

/**
 * Subscribe to incoming `realtime_audio` chunks from the active run stream.
 */
export function subscribeRealtimeAudio(listener: RealtimeAudioChunkListener): () => void {
  realtimeAudioListeners.add(listener)
  return () => {
    realtimeAudioListeners.delete(listener)
  }
}

/**
 * Subscribe to barge-in (`realtime_interrupted`) events from the active run stream.
 */
export function subscribeRealtimeInterrupted(listener: RealtimeInterruptedListener): () => void {
  realtimeInterruptedListeners.add(listener)
  return () => {
    realtimeInterruptedListeners.delete(listener)
  }
}

export function resolveOutputName(template: string, iteration: number): string {
  const trimmed = template.trim()
  if (!trimmed) return ''
  if (trimmed.includes('{iteration_count}')) {
    return trimmed.replace(/\{iteration_count\}/g, String(iteration))
  }
  return `${trimmed}-${iteration}`
}

export type FeedLayout = 'list' | 'gallery' | 'mosaic'

function loadInitialFeedLayout(): FeedLayout {
  try {
    const saved = localStorage.getItem('muse:feedLayout')
    if (saved === 'list' || saved === 'gallery' || saved === 'mosaic') {
      return saved
    }
  } catch {
    // ignore storage errors
  }
  return 'gallery'
}

export interface StudioToast {
  id: string
  kind: 'info' | 'success' | 'warning' | 'error'
  message: string
  createdAt: string
}

export interface AppStoreState {
  // Initialization & Global Errors
  initialized: boolean
  isInitializing: boolean
  globalError: string | null
  toasts: StudioToast[]

  // Auth (strict write-only status — never stores raw key/prefix/length)
  keyStatus: ApiKeyStatus
  connectionTest: ConnectionTestResult | null
  isTestingConnection: boolean

  // Settings & Layout
  theme: ThemeMode
  sidebarCollapsed: boolean
  inspectorCollapsed: boolean
  hideMixedRealtimeVoiceWarning: boolean
  apiKeyModalOpen: boolean
  internalPromptsModalOpen: boolean
  usageDrawerOpen: boolean
  projectSwitcherOpen: boolean
  feedLayout: FeedLayout

  // Internal Prompts (Reasoning / Resonant models)
  internalPrompts: InternalPromptInfo[]
  isLoadingInternalPrompts: boolean
  isSavingInternalPrompt: boolean

  // Workspace & Projects
  workspaceRootPath: string | null
  workspaceExists: boolean
  workspaceProjects: WorkspaceProjectItem[]
  isLoadingWorkspace: boolean
  isCreatingProject: boolean
  activeProject: ProjectSummary | null
  recentProjects: ProjectSummary[]
  isLoadingProject: boolean

  // Assets & Subfolders
  assets: AssetRef[]
  subfolders: string[]
  activeSubfolder: string
  subfolderManuallyOverridden: boolean
  selectedAssetId: string | null
  isLoadingAssets: boolean

  // Closed-loop Composer & Output-to-Input Chaining
  activeStudio: StudioMode
  prompt: string
  attachedInputs: AssetRef[]
  promptWithReasoningEnabled: boolean
  promptReasoningModelId: string
  outputNameTemplate: string
  outputIterationCount: number

  // Models
  models: ModelInfo[]
  selectedModelByStudio: Record<StudioMode, string>
  isSyncingModels: boolean
  apiStatus: ApiStatusInfo | null

  // Per-studio Modality Parameters
  reasoningParams: ReasoningParams
  imageParams: ImageParams
  videoParams: VideoParams
  voiceParams: VoiceParams
  segmentParams: SegmentParams

  // Runs & Streaming
  runs: RunRecord[]
  activeRunId: string | null
  activeStreamText: string
  activeStreamReasoning: string
  activeRefinedPrompt: string | null
  isRunning: boolean
  realtimeSessionId: string | null
  realtimeState: 'idle' | 'connecting' | 'connected' | 'stopping' | 'error'
  realtimeError: string | null
  realtimeTranscript: RealtimeTranscriptLine[]

  // Usage & Cost Ledger
  usageSummary: UsageSummary
  usageEntries: UsageLedgerEntry[]
  usageScopeFilter: 'project' | 'global'
  isLoadingUsage: boolean

  // Mixed Spark Chat
  mixedChats: MixedChatSummary[]
  activeMixedChat: MixedChatSession | null
  activeMixedChatId: string | null
  mixedLoading: boolean
  mixedStreamingMessageId: string | null

  // App Updates (GitHub Releases)
  updateStatus: UpdateStatus | null

  // Actions: Lifecycle & Events
  initialize: () => Promise<void>
  subscribeEvents: () => () => void
  pushToast: (kind: StudioToast['kind'], message: string) => void
  dismissToast: (id: string) => void
  clearGlobalError: () => void

  // Actions: UI & Settings
  setTheme: (theme: ThemeMode) => Promise<void>
  toggleTheme: () => Promise<void>
  setSidebarCollapsed: (collapsed: boolean) => Promise<void>
  setInspectorCollapsed: (collapsed: boolean) => Promise<void>
  setHideMixedRealtimeVoiceWarning: (hide: boolean) => Promise<void>
  setApiKeyModalOpen: (open: boolean) => void
  setInternalPromptsModalOpen: (open: boolean) => void
  setUsageDrawerOpen: (open: boolean) => void
  setProjectSwitcherOpen: (open: boolean) => void
  setFeedLayout: (layout: FeedLayout) => void

  // Actions: Internal Prompts
  refreshInternalPrompts: () => Promise<void>
  saveCustomInternalPrompt: (
    id: InternalPromptId,
    content: string,
    baseVersion?: number
  ) => Promise<boolean>
  resetInternalPrompt: (id: InternalPromptId) => Promise<boolean>

  // Actions: Auth (write-only)
  refreshKeyStatus: () => Promise<void>
  replaceApiKey: (apiKey: string) => Promise<{ ok: boolean; message?: string }>
  clearApiKey: () => Promise<{ ok: boolean; message?: string }>
  testConnection: () => Promise<ConnectionTestResult>

  // Actions: Workspace & Projects
  refreshWorkspace: () => Promise<void>
  selectWorkspaceFolder: () => Promise<boolean>
  createProjectInWorkspace: (name: string) => Promise<boolean>
  revealWorkspaceFolder: () => Promise<void>
  refreshProjects: () => Promise<void>
  openProjectDialog: () => Promise<ProjectSummary | null>
  openProject: (rootPath: string) => Promise<ProjectSummary | null>
  createProject: (rootPath: string, name?: string) => Promise<ProjectSummary | null>
  closeProject: () => Promise<void>
  revealProjectFolder: (projectId?: string) => Promise<void>
  removeRecentProject: (projectId: string) => Promise<void>

  // Actions: Assets & Subfolders
  refreshAssets: (projectId?: string) => Promise<void>
  importFilesDialog: () => Promise<AssetRef[]>
  importFilePaths: (paths: string[]) => Promise<AssetRef[]>
  addTextReference: (title: string, content: string) => Promise<AssetRef | null>
  promoteOutputToReference: (assetId: string) => Promise<AssetRef | null>
  createSubfolder: (subfolder: string) => Promise<string[]>
  revealAsset: (assetId: string) => Promise<void>
  renameAsset: (assetId: string, newName: string) => Promise<AssetRef | null>
  deleteAsset: (assetId: string) => Promise<boolean>
  readAssetText: (assetId: string) => Promise<string | null>
  setSelectedAssetId: (assetId: string | null) => void
  setActiveSubfolder: (subfolder: string, isManual?: boolean) => void

  // Actions: Studios, Composer & Output-to-Input Chaining
  setActiveStudio: (studio: StudioMode) => void
  setPrompt: (prompt: string) => void
  reusePrompt: (text: string, label?: string) => void
  setPromptWithReasoningEnabled: (enabled: boolean) => void
  setPromptReasoningModelId: (modelId: string) => void
  setOutputNameTemplate: (template: string) => void
  setOutputIterationCount: (count: number) => void
  resetOutputIterationCount: () => void
  attachInput: (asset: AssetRef, switchToStudio?: StudioMode) => void
  detachInput: (assetId: string) => void
  clearAttachedInputs: () => void

  // Actions: Models & Parameters
  refreshModels: () => Promise<void>
  syncModels: () => Promise<void>
  refreshApiStatus: () => Promise<void>
  setSelectedModel: (studio: StudioMode, modelId: string) => void
  updateReasoningParams: (patch: Partial<ReasoningParams>) => void
  updateImageParams: (patch: Partial<ImageParams>) => void
  updateVideoParams: (patch: Partial<VideoParams>) => void
  updateVoiceParams: (patch: Partial<VoiceParams>) => void
  updateSegmentParams: (patch: Partial<SegmentParams>) => void

  // Actions: Runs & Realtime
  refreshRuns: (projectId?: string) => Promise<void>
  executeRun: (overrides?: Partial<RunRequest>) => Promise<RunRecord | null>
  cancelActiveRun: (runId?: string) => Promise<void>
  cancelRun: (runId: string) => Promise<void>
  startRealtime: (
    mode: 'realtime_asr' | 'realtime_voice',
    options?: {
      mixedChatId?: string
      instructions?: string
      sampleRate?: number
    }
  ) => Promise<boolean>
  sendRealtimeChunk: (input: {
    type: 'audio_chunk' | 'text' | 'commit' | 'config'
    audioBase64?: string
    mimeType?: string
    text?: string
    config?: Record<string, unknown>
  }) => Promise<void>
  stopRealtime: () => Promise<void>
  clearRealtimeTranscript: () => void
  handleStreamEvent: (event: RunStreamEvent) => void

  // Actions: Usage & Ledger
  refreshUsage: (projectId?: string | null) => Promise<void>
  refreshUsageEntries: (scope?: 'project' | 'global', limit?: number) => Promise<void>
  setUsageScopeFilter: (scope: 'project' | 'global') => void
  updateUsageBudget: (input: {
    currentMonthlyCostUsd?: number
    monthlyLimitUsd?: number | null
  }) => Promise<{ ok: boolean; message?: string }>

  // Actions: App Updates
  checkForUpdates: () => Promise<UpdateStatus | null>
  installUpdate: () => Promise<void>

  // Actions: Mixed Spark Chat
  refreshMixedChats: (projectId?: string) => Promise<void>
  createMixedChat: (title?: string) => Promise<MixedChatSession | null>
  selectMixedChat: (chatId: string) => Promise<MixedChatSession | null>
  renameMixedChat: (chatId: string, title: string) => Promise<void>
  deleteMixedChat: (chatId: string) => Promise<void>
  sendMixedMessage: (text: string, attachmentAssetIds?: string[]) => Promise<boolean>
  answerMixedQuestions: (
    messageId: string,
    answers: Record<string, string | string[]>
  ) => Promise<void>
  retryMixedGeneration: (messageId: string, generationId: string) => Promise<void>
  cancelMixedTurn: () => Promise<void>
  appendMixedVoiceTurn: (input: {
    chatId: string
    role: 'user' | 'assistant'
    text: string
    modelId?: string
  }) => Promise<MixedChatSession | null>
  handleMixedChatEvent: (event: MixedChatEvent) => void

  // Actions: Video Extend helper
  startVideoExtend: (assetId: string) => void
}

function isModelValidForStudio(model: ModelInfo | undefined, studio: StudioMode): boolean {
  if (!model) return false
  const mode = model.studioMode ?? 'reasoning'
  return studio === 'mixed' ? mode === 'reasoning' : mode === studio
}

function sanitizeSelectedModels(
  selected: Record<StudioMode, string>,
  models: ModelInfo[]
): Record<StudioMode, string> {
  const next = { ...selected }
  for (const studio of Object.keys(DEFAULT_MODEL_BY_STUDIO) as StudioMode[]) {
    const candidateId = next[studio]
    const candidate = models.find((m) => m.id === candidateId) ?? getBuiltinModel(candidateId)
    if (!isModelValidForStudio(candidate, studio)) {
      const firstValid = models.find(
        (m) => m.availableInApi !== false && isModelValidForStudio(m, studio)
      )
      next[studio] = firstValid?.id ?? DEFAULT_MODEL_BY_STUDIO[studio]
    }
  }
  return next
}

function extractMentionedAssets(
  text: string,
  projectAssets: AssetRef[],
  existingAttached: AssetRef[]
): AssetRef[] {
  if (!text.includes('@') || projectAssets.length === 0) return []
  const matched: AssetRef[] = []
  const seenFilenames = new Set(existingAttached.map((a) => a.filename.toLowerCase()))
  for (const asset of projectAssets) {
    const key = asset.filename.toLowerCase()
    if (seenFilenames.has(key)) continue
    const escaped = asset.filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`(?:^|\\s)@${escaped}(?=\\s|$|[.,!?;:)\\]}])`, 'i')
    if (regex.test(text)) {
      seenFilenames.add(key)
      matched.push(asset)
    }
  }
  return matched
}

function getCurrentLocalMonthKey(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

function emptyUsageTotals(): UsageTotals {
  return {
    costUsd: 0,
    runCount: 0,
    inputTokens: 0,
    cachedInputTokens: 0,
    outputTokens: 0,
    reasoningTokens: 0,
    imagesGenerated: 0,
    videoSeconds: 0,
    audioMinutes: 0,
    samImages: 0,
    samVideoFrames: 0
  }
}

function createEmptyUsageSummary(): UsageSummary {
  return {
    global: emptyUsageTotals(),
    project: null,
    activeProjectId: null,
    byModelGlobal: [],
    byModelProject: [],
    monthly: {
      monthKey: getCurrentLocalMonthKey(),
      trackedCostUsd: 0,
      costOffsetUsd: 0,
      effectiveCostUsd: 0,
      limitUsd: null,
      percentUsed: null,
      limitExceeded: false
    },
    updatedAt: new Date().toISOString()
  }
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme)
  }
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function projectScopedReset() {
  return {
    isRunning: false,
    attachedInputs: [] as AssetRef[],
    selectedAssetId: null as string | null,
    runs: [] as RunRecord[],
    activeRunId: null as string | null,
    activeStreamText: '',
    activeStreamReasoning: '',
    activeRefinedPrompt: null as string | null,
    realtimeSessionId: null as string | null,
    realtimeState: 'idle' as const,
    realtimeError: null as string | null,
    realtimeTranscript: [] as RealtimeTranscriptLine[],
    mixedChats: [] as MixedChatSummary[],
    activeMixedChat: null as MixedChatSession | null,
    activeMixedChatId: null as string | null,
    mixedStreamingMessageId: null as string | null
  }
}

export const useAppStore = create<AppStoreState>((set, get) => ({
  initialized: false,
  isInitializing: false,
  globalError: null,
  toasts: [],

  keyStatus: {
    configured: false,
    state: 'missing',
    updatedAt: null,
    encryptionBackend: 'none'
  },
  connectionTest: null,
  isTestingConnection: false,

  theme: 'dark',
  sidebarCollapsed: false,
  inspectorCollapsed: false,
  hideMixedRealtimeVoiceWarning: false,
  apiKeyModalOpen: false,
  internalPromptsModalOpen: false,
  usageDrawerOpen: false,
  projectSwitcherOpen: false,
  feedLayout: loadInitialFeedLayout(),

  internalPrompts: [],
  isLoadingInternalPrompts: false,
  isSavingInternalPrompt: false,

  workspaceRootPath: null,
  workspaceExists: false,
  workspaceProjects: [],
  isLoadingWorkspace: false,
  isCreatingProject: false,
  activeProject: null,
  recentProjects: [],
  isLoadingProject: false,

  assets: [],
  subfolders: Object.values(DEFAULT_SUBFOLDER_BY_STUDIO),
  activeSubfolder: DEFAULT_SUBFOLDER_BY_STUDIO.reasoning,
  subfolderManuallyOverridden: false,
  selectedAssetId: null,
  isLoadingAssets: false,

  activeStudio: 'reasoning',
  prompt: '',
  attachedInputs: [],
  promptWithReasoningEnabled: false,
  promptReasoningModelId: DEFAULT_MODEL_BY_STUDIO.reasoning,
  outputNameTemplate: '',
  outputIterationCount: 1,

  models: BUILTIN_MODEL_CATALOG,
  selectedModelByStudio: { ...DEFAULT_MODEL_BY_STUDIO },
  isSyncingModels: false,
  apiStatus: null,

  reasoningParams: {
    endpoint: 'chat_completions',
    reasoningEffort: 'medium',
    maxTokens: 4096,
    temperature: 0.7,
    systemPrompt: ''
  },
  imageParams: {
    mode: 'generate',
    size: '1024x1024',
    aspectRatio: '1:1',
    count: 1
  },
  videoParams: {
    durationSeconds: 5,
    aspectRatio: '16:9',
    resolution: '720p'
  },
  voiceParams: {
    mode: 'batch_transcribe',
    diarize: true,
    delegatedModelId: 'muse-ember-1.1',
    sampleRate: 16000
  },
  segmentParams: {
    textPrompts: [],
    points: [],
    boxes: []
  },

  runs: [],
  activeRunId: null,
  activeStreamText: '',
  activeStreamReasoning: '',
  activeRefinedPrompt: null,
  isRunning: false,
  realtimeSessionId: null,
  realtimeState: 'idle',
  realtimeError: null,
  realtimeTranscript: [],

  usageSummary: createEmptyUsageSummary(),
  usageEntries: [],
  usageScopeFilter: 'global',
  isLoadingUsage: false,

  mixedChats: [],
  activeMixedChat: null,
  activeMixedChatId: null,
  mixedLoading: false,
  mixedStreamingMessageId: null,

  updateStatus: null,

  pushToast: (kind, message) => {
    const existing = get().toasts.some((t) => t.kind === kind && t.message === message)
    if (existing) return
    const id = makeId('toast')
    const toast: StudioToast = {
      id,
      kind,
      message,
      createdAt: new Date().toISOString()
    }
    set((s) => ({ toasts: [...s.toasts.slice(-4), toast] }))
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        get().dismissToast(id)
      }, kind === 'error' ? 6000 : 3500)
    }
  },

  dismissToast: (id) => {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
  },

  clearGlobalError: () => set({ globalError: null }),

  initialize: async () => {
    if (get().initialized || get().isInitializing) return
    set({ isInitializing: true, globalError: null })

    try {
      if (typeof window === 'undefined' || !window.muse) {
        applyThemeToDocument(get().theme)
        set({ initialized: true, isInitializing: false })
        return
      }

      const [settingsRes, keyRes, recentRes, workspaceRes, modelsRes, updateRes, promptsRes] =
        await Promise.all([
          window.muse.settings.get(),
          window.muse.auth.getKeyStatus(),
          window.muse.projects.listRecent(),
          window.muse.projects.getWorkspace(),
          window.muse.models.list(),
          window.muse.updates.getStatus(),
          window.muse.prompts.list()
        ])

      let nextTheme: ThemeMode = 'dark'
      let sidebarCollapsed = false
      let inspectorCollapsed = false
      let hideMixedRealtimeVoiceWarning = false
      let activeProjectId: string | null = null
      let defaultModelId = DEFAULT_MODEL_BY_STUDIO.reasoning

      if (settingsRes.ok) {
        const s: AppSettings = settingsRes.data
        nextTheme = s.theme
        sidebarCollapsed = s.sidebarCollapsed
        inspectorCollapsed = s.inspectorCollapsed
        hideMixedRealtimeVoiceWarning = Boolean(s.hideMixedRealtimeVoiceWarning)
        activeProjectId = s.activeProjectId
        defaultModelId = s.defaultModelId || defaultModelId
        set((prev) => ({
          reasoningParams: {
            ...prev.reasoningParams,
            reasoningEffort: s.defaultReasoningEffort || prev.reasoningParams.reasoningEffort
          }
        }))
      }
      applyThemeToDocument(nextTheme)

      const recentProjects = recentRes.ok ? recentRes.data : []
      const workspaceState = workspaceRes.ok ? workspaceRes.data : null

      const loadedModels =
        modelsRes.ok && modelsRes.data.length > 0 ? modelsRes.data : BUILTIN_MODEL_CATALOG
      const sanitizedModels = sanitizeSelectedModels(
        {
          ...get().selectedModelByStudio,
          reasoning: defaultModelId
        },
        loadedModels
      )
      if (settingsRes.ok && sanitizedModels.reasoning !== defaultModelId && window.muse) {
        void window.muse.settings.update({ defaultModelId: sanitizedModels.reasoning })
      }

      set((prev) => ({
        theme: nextTheme,
        sidebarCollapsed,
        inspectorCollapsed,
        hideMixedRealtimeVoiceWarning,
        keyStatus: keyRes.ok ? keyRes.data : prev.keyStatus,
        recentProjects,
        workspaceRootPath: workspaceState?.workspaceRootPath ?? null,
        workspaceExists: workspaceState?.workspaceExists ?? false,
        workspaceProjects: workspaceState?.projects ?? [],
        models: loadedModels,
        updateStatus: updateRes.ok ? updateRes.data : prev.updateStatus,
        internalPrompts: promptsRes.ok ? promptsRes.data : prev.internalPrompts,
        selectedModelByStudio: sanitizedModels
      }))

      // Attempt to reopen last active project if it still exists
      if (activeProjectId) {
        const wsMatch = workspaceState?.projects.find((p) => p.id === activeProjectId && p.exists)
        const recentMatch = recentProjects.find((p) => p.id === activeProjectId && p.exists)
        const match = wsMatch ?? recentMatch
        if (match) {
          await get().openProject(match.rootPath)
        }
      }

      await get().refreshUsage(get().activeProject?.id ?? null)
      await get().refreshUsageEntries(get().activeProject ? 'project' : 'global')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to initialize Muse Studio'
      set({ globalError: msg })
    } finally {
      set({ initialized: true, isInitializing: false })
    }
  },

  subscribeEvents: () => {
    if (typeof window === 'undefined' || !window.muse) {
      return () => {}
    }

    const unsubs: Array<() => void> = []

    unsubs.push(
      window.muse.usage.onUpdated((summary) => {
        set({ usageSummary: summary })
        const scope = get().activeProject ? get().usageScopeFilter : 'global'
        void get().refreshUsageEntries(scope)
      })
    )

    unsubs.push(
      window.muse.projects.onChanged((event) => {
        const prevId = get().activeProject?.id ?? null
        const nextId = event.activeProject?.id ?? null
        set({
          activeProject: event.activeProject,
          recentProjects: event.recentProjects,
          usageScopeFilter: event.activeProject ? get().usageScopeFilter : 'global'
        })
        void get().refreshWorkspace()
        if (nextId !== prevId) {
          set(projectScopedReset())
          if (nextId) {
            void get().refreshAssets(nextId)
            void get().refreshRuns(nextId)
            void get().refreshUsage(nextId)
            void get().refreshMixedChats(nextId)
          } else {
            set({
              assets: [],
              subfolders: Object.values(DEFAULT_SUBFOLDER_BY_STUDIO)
            })
            void get().refreshUsage(null)
          }
        }
      })
    )

    unsubs.push(
      window.muse.updates.onStatus((status) => {
        set({ updateStatus: status })
      })
    )

    unsubs.push(
      window.muse.mixedChat.onEvent((event) => {
        get().handleMixedChatEvent(event)
      })
    )

    unsubs.push(
      window.muse.assets.onUpdated((event) => {
        const activeId = get().activeProject?.id
        if (!activeId || event.projectId !== activeId) return
        if (event.assets || event.subfolders) {
          set((s) => ({
            assets: event.assets ?? s.assets,
            subfolders: event.subfolders ?? s.subfolders
          }))
        } else {
          void get().refreshAssets(activeId)
        }
      })
    )

    unsubs.push(
      window.muse.runs.onStreamEvent((event) => {
        get().handleStreamEvent(event)
      })
    )

    return () => {
      for (const unsub of unsubs) {
        try {
          unsub()
        } catch {
          // ignore teardown errors
        }
      }
    }
  },

  setTheme: async (theme) => {
    applyThemeToDocument(theme)
    set({ theme })
    if (window.muse) {
      await window.muse.settings.update({ theme })
    }
  },

  toggleTheme: async () => {
    const next: ThemeMode = get().theme === 'dark' ? 'light' : 'dark'
    await get().setTheme(next)
  },

  setSidebarCollapsed: async (collapsed) => {
    set({ sidebarCollapsed: collapsed })
    if (window.muse) {
      await window.muse.settings.update({ sidebarCollapsed: collapsed })
    }
  },

  setInspectorCollapsed: async (collapsed) => {
    set({ inspectorCollapsed: collapsed })
    if (window.muse) {
      await window.muse.settings.update({ inspectorCollapsed: collapsed })
    }
  },

  setHideMixedRealtimeVoiceWarning: async (hide) => {
    set({ hideMixedRealtimeVoiceWarning: hide })
    if (window.muse) {
      await window.muse.settings.update({ hideMixedRealtimeVoiceWarning: hide })
    }
  },

  setApiKeyModalOpen: (open) => {
    set({ apiKeyModalOpen: open })
    if (!open) {
      set({ connectionTest: null })
    }
  },

  setInternalPromptsModalOpen: (open) => {
    set({ internalPromptsModalOpen: open })
    if (open) {
      void get().refreshInternalPrompts()
    }
  },

  refreshInternalPrompts: async () => {
    if (!window.muse) return
    set({ isLoadingInternalPrompts: true })
    try {
      const res = await window.muse.prompts.list()
      if (res.ok) {
        set({ internalPrompts: res.data })
      } else {
        get().pushToast('error', res.error.message || 'Failed to load internal prompts.')
      }
    } finally {
      set({ isLoadingInternalPrompts: false })
    }
  },

  saveCustomInternalPrompt: async (id, content, baseVersion) => {
    if (!window.muse) return false
    set({ isSavingInternalPrompt: true })
    try {
      const res = await window.muse.prompts.setCustom({ id, content, baseVersion })
      if (!res.ok) {
        get().pushToast('error', res.error.message || 'Failed to save custom prompt.')
        return false
      }
      set({ internalPrompts: res.data })
      get().pushToast('success', 'Custom prompt saved. It will be preserved across updates.')
      return true
    } finally {
      set({ isSavingInternalPrompt: false })
    }
  },

  resetInternalPrompt: async (id) => {
    if (!window.muse) return false
    set({ isSavingInternalPrompt: true })
    try {
      const res = await window.muse.prompts.reset({ id })
      if (!res.ok) {
        get().pushToast('error', res.error.message || 'Failed to reset prompt.')
        return false
      }
      set({ internalPrompts: res.data })
      get().pushToast('info', 'Prompt reset to the latest built-in default.')
      return true
    } finally {
      set({ isSavingInternalPrompt: false })
    }
  },

  setUsageDrawerOpen: (open) => {
    set({ usageDrawerOpen: open })
    if (open) {
      const scope = get().activeProject ? get().usageScopeFilter : 'global'
      void get().refreshUsage(get().activeProject?.id ?? null)
      void get().refreshUsageEntries(scope)
    }
  },

  setProjectSwitcherOpen: (open) => {
    set({ projectSwitcherOpen: open })
    if (open) {
      void get().refreshProjects()
    }
  },

  setFeedLayout: (layout) => {
    try {
      localStorage.setItem('muse:feedLayout', layout)
    } catch {
      // ignore storage errors
    }
    set({ feedLayout: layout })
  },

  refreshKeyStatus: async () => {
    if (!window.muse) return
    const res = await window.muse.auth.getKeyStatus()
    if (res.ok) {
      set({ keyStatus: res.data })
    }
  },

  replaceApiKey: async (apiKey) => {
    if (!window.muse) return { ok: false, message: 'IPC bridge unavailable' }
    const res = await window.muse.auth.replaceKey(apiKey)
    if (res.ok) {
      set({ keyStatus: res.data, connectionTest: null })
      get().pushToast('success', 'API key saved securely.')
      return { ok: true }
    }
    return { ok: false, message: res.error.message }
  },

  clearApiKey: async () => {
    if (!window.muse) return { ok: false, message: 'IPC bridge unavailable' }
    const res = await window.muse.auth.clearKey()
    if (res.ok) {
      set({ keyStatus: res.data, connectionTest: null })
      get().pushToast('info', 'API key removed.')
      return { ok: true }
    }
    return { ok: false, message: res.error.message }
  },

  testConnection: async () => {
    set({ isTestingConnection: true, connectionTest: null })
    try {
      if (!window.muse) {
        const res: ConnectionTestResult = {
          connected: false,
          message: 'IPC bridge unavailable'
        }
        set({ connectionTest: res })
        return res
      }
      const res = await window.muse.auth.testConnection()
      if (res.ok) {
        set({ connectionTest: res.data })
        return res.data
      }
      const fail: ConnectionTestResult = {
        connected: false,
        message: res.error.message
      }
      set({ connectionTest: fail })
      return fail
    } finally {
      set({ isTestingConnection: false })
    }
  },

  refreshWorkspace: async () => {
    if (!window.muse) return
    set({ isLoadingWorkspace: true })
    try {
      const res = await window.muse.projects.getWorkspace()
      if (res.ok) {
        set({
          workspaceRootPath: res.data.workspaceRootPath,
          workspaceExists: res.data.workspaceExists,
          workspaceProjects: res.data.projects
        })
      }
    } finally {
      set({ isLoadingWorkspace: false })
    }
  },

  selectWorkspaceFolder: async () => {
    if (!window.muse) return false
    set({ isLoadingWorkspace: true })
    try {
      const res = await window.muse.projects.selectWorkspaceFolder()
      if (!res.ok) {
        get().pushToast('error', res.error.message)
        return false
      }
      if (!res.data) {
        // User cancelled folder dialog
        return false
      }
      const nextActive = res.data.activeProject
      const prevActiveId = get().activeProject?.id ?? null
      set({
        workspaceRootPath: res.data.workspaceRootPath,
        workspaceExists: res.data.workspaceExists,
        workspaceProjects: res.data.projects,
        activeProject: nextActive,
        projectSwitcherOpen: false,
        usageScopeFilter: nextActive ? get().usageScopeFilter : 'global'
      })
      if (nextActive?.id !== prevActiveId) {
        set(projectScopedReset())
      }
      if (nextActive) {
        await Promise.all([
          get().refreshProjects(),
          get().refreshAssets(nextActive.id),
          get().refreshRuns(nextActive.id),
          get().refreshUsage(nextActive.id),
          get().refreshMixedChats(nextActive.id)
        ])
      } else {
        set({
          assets: [],
          subfolders: Object.values(DEFAULT_SUBFOLDER_BY_STUDIO)
        })
        await Promise.all([get().refreshProjects(), get().refreshUsage(null)])
      }
      const count = res.data.projects.length
      get().pushToast(
        'success',
        count > 0
          ? `Workspace folder set (${count} project${count === 1 ? '' : 's'} found).`
          : 'Workspace folder set. Create your first project in the side panel.'
      )
      return true
    } finally {
      set({ isLoadingWorkspace: false })
    }
  },

  createProjectInWorkspace: async (name) => {
    const trimmed = name.trim()
    if (!trimmed) {
      get().pushToast('warning', 'Enter a project name first.')
      return false
    }
    if (!window.muse) return false
    set({ isCreatingProject: true })
    try {
      const res = await window.muse.projects.createInWorkspace(trimmed)
      if (!res.ok) {
        get().pushToast('error', res.error.message)
        return false
      }
      const project = res.data
      set({
        activeProject: project,
        projectSwitcherOpen: false,
        ...projectScopedReset()
      })
      await Promise.all([
        get().refreshWorkspace(),
        get().refreshProjects(),
        get().refreshAssets(project.id),
        get().refreshRuns(project.id),
        get().refreshUsage(project.id),
        get().refreshMixedChats(project.id)
      ])
      get().pushToast('success', `Created project "${project.name}"`)
      return true
    } finally {
      set({ isCreatingProject: false })
    }
  },

  revealWorkspaceFolder: async () => {
    if (!window.muse) return
    const res = await window.muse.projects.revealWorkspaceFolder()
    if (!res.ok) {
      get().pushToast('error', res.error.message)
    }
  },

  refreshProjects: async () => {
    if (!window.muse) return
    const res = await window.muse.projects.listRecent()
    if (res.ok) {
      set({ recentProjects: res.data })
    }
  },

  openProjectDialog: async () => {
    if (!window.muse) return null
    set({ isLoadingProject: true })
    try {
      const res = await window.muse.projects.openDialog()
      if (res.ok && res.data) {
        set({
          activeProject: res.data,
          projectSwitcherOpen: false,
          ...projectScopedReset()
        })
        await Promise.all([
          get().refreshProjects(),
          get().refreshAssets(res.data.id),
          get().refreshRuns(res.data.id),
          get().refreshUsage(res.data.id),
          get().refreshMixedChats(res.data.id)
        ])
        get().pushToast('success', `Opened project "${res.data.name}"`)
        return res.data
      }
      if (!res.ok) {
        get().pushToast('error', res.error.message)
      }
      return null
    } finally {
      set({ isLoadingProject: false })
    }
  },

  openProject: async (rootPath) => {
    if (!window.muse) return null
    set({ isLoadingProject: true })
    try {
      const res = await window.muse.projects.open(rootPath)
      if (res.ok) {
        set({
          activeProject: res.data,
          projectSwitcherOpen: false,
          ...projectScopedReset()
        })
        await Promise.all([
          get().refreshWorkspace(),
          get().refreshProjects(),
          get().refreshAssets(res.data.id),
          get().refreshRuns(res.data.id),
          get().refreshUsage(res.data.id),
          get().refreshMixedChats(res.data.id)
        ])
        return res.data
      }
      get().pushToast('error', res.error.message)
      return null
    } finally {
      set({ isLoadingProject: false })
    }
  },

  createProject: async (rootPath, name) => {
    if (!window.muse) return null
    set({ isLoadingProject: true })
    try {
      const res = await window.muse.projects.create({ rootPath, name })
      if (res.ok) {
        set({
          activeProject: res.data,
          projectSwitcherOpen: false,
          ...projectScopedReset()
        })
        await Promise.all([
          get().refreshProjects(),
          get().refreshAssets(res.data.id),
          get().refreshRuns(res.data.id),
          get().refreshUsage(res.data.id),
          get().refreshMixedChats(res.data.id)
        ])
        get().pushToast('success', `Created project "${res.data.name}"`)
        return res.data
      }
      get().pushToast('error', res.error.message)
      return null
    } finally {
      set({ isLoadingProject: false })
    }
  },

  closeProject: async () => {
    if (!window.muse) return
    const res = await window.muse.projects.close()
    if (res.ok) {
      set({
        activeProject: null,
        assets: [],
        ...projectScopedReset(),
        usageScopeFilter: 'global',
        projectSwitcherOpen: false
      })
      await Promise.all([get().refreshWorkspace(), get().refreshUsage(null)])
    }
  },

  revealProjectFolder: async (projectId) => {
    if (!window.muse) return
    await window.muse.projects.revealFolder(projectId ?? get().activeProject?.id)
  },

  removeRecentProject: async (projectId) => {
    if (!window.muse) return
    const res = await window.muse.projects.removeRecent(projectId)
    if (res.ok) {
      const removedActive = get().activeProject?.id === projectId
      set({
        recentProjects: res.data,
        ...(removedActive
          ? {
              activeProject: null,
              assets: [],
              ...projectScopedReset()
            }
          : {})
      })
    }
  },

  refreshAssets: async (projectId) => {
    const pid = projectId ?? get().activeProject?.id
    if (!pid || !window.muse) return
    set({ isLoadingAssets: true })
    try {
      const [assetsRes, foldersRes] = await Promise.all([
        window.muse.assets.list({ projectId: pid }),
        window.muse.assets.listSubfolders({ projectId: pid })
      ])
      if (get().activeProject?.id !== pid) return
      if (assetsRes.ok) {
        set({ assets: assetsRes.data })
      }
      if (foldersRes.ok) {
        set({ subfolders: foldersRes.data })
      }
    } finally {
      set({ isLoadingAssets: false })
    }
  },

  importFilesDialog: async () => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) {
      get().pushToast('warning', 'Open a project folder before importing references.')
      return []
    }
    const res = await window.muse.assets.importDialog({ projectId: pid })
    if (res.ok) {
      if (res.data.length > 0) {
        get().pushToast('success', `Imported ${res.data.length} reference file(s).`)
        await get().refreshAssets(pid)
      }
      return res.data
    }
    get().pushToast('error', res.error.message)
    return []
  },

  importFilePaths: async (paths) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse || paths.length === 0) return []
    const res = await window.muse.assets.importPaths({ projectId: pid, paths })
    if (res.ok) {
      if (res.data.length > 0) {
        get().pushToast('success', `Imported ${res.data.length} reference file(s).`)
        await get().refreshAssets(pid)
      }
      return res.data
    }
    get().pushToast('error', res.error.message)
    return []
  },

  addTextReference: async (title, content) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) {
      get().pushToast('warning', 'Open a project folder first.')
      return null
    }
    const res = await window.muse.assets.addTextReference({ projectId: pid, title, content })
    if (res.ok) {
      get().pushToast('success', `Saved note "${res.data.filename}" to references.`)
      await get().refreshAssets(pid)
      return res.data
    }
    get().pushToast('error', res.error.message)
    return null
  },

  promoteOutputToReference: async (assetId) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) return null
    const res = await window.muse.assets.promoteOutputToReference({ projectId: pid, assetId })
    if (res.ok) {
      get().pushToast('success', `Saved "${res.data.filename}" to references.`)
      await get().refreshAssets(pid)
      return res.data
    }
    get().pushToast('error', res.error.message)
    return null
  },

  createSubfolder: async (subfolder) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) return get().subfolders
    const res = await window.muse.assets.createSubfolder({ projectId: pid, subfolder })
    if (res.ok) {
      set({ subfolders: res.data, activeSubfolder: subfolder.trim() })
      get().pushToast('success', `Created outputs/${subfolder.trim()}/`)
      return res.data
    }
    get().pushToast('error', res.error.message)
    return get().subfolders
  },

  revealAsset: async (assetId) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) return
    await window.muse.assets.reveal({ projectId: pid, assetId })
  },

  renameAsset: async (assetId, newName) => {
    const pid = get().activeProject?.id
    const trimmed = newName.trim()
    if (!pid || !trimmed || !window.muse) return null
    const res = await window.muse.assets.renameAsset({
      projectId: pid,
      assetId,
      newName: trimmed
    })
    if (res.ok) {
      const updated = res.data
      set((s) => ({
        assets: s.assets.map((a) => (a.id === updated.id ? updated : a)),
        attachedInputs: s.attachedInputs.map((a) => (a.id === updated.id ? updated : a))
      }))
      get().pushToast('success', `Renamed to "${updated.filename}".`)
      return updated
    }
    get().pushToast('error', res.error.message)
    return null
  },

  deleteAsset: async (assetId) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) return false
    const res = await window.muse.assets.delete({ projectId: pid, assetId })
    if (res.ok) {
      set((s) => {
        const wasAttached = s.attachedInputs.some((a) => a.id === assetId)
        const extendSourceId =
          s.videoParams.mode === 'extend'
            ? s.videoParams.extendFromAssetId ??
              s.attachedInputs.find((a) => a.modality === 'video')?.id
            : undefined
        const nextPrompt =
          wasAttached && s.activeStudio === 'video'
            ? removeReferenceFromPrompt(s.prompt, assetId, s.attachedInputs, extendSourceId)
            : s.prompt
        const shouldResetExtend = s.videoParams.mode === 'extend' && extendSourceId === assetId

        return {
          assets: s.assets.filter((a) => a.id !== assetId),
          attachedInputs: s.attachedInputs.filter((a) => a.id !== assetId),
          selectedAssetId: s.selectedAssetId === assetId ? null : s.selectedAssetId,
          prompt: nextPrompt,
          ...(shouldResetExtend
            ? {
                videoParams: {
                  ...s.videoParams,
                  mode: 'generate' as const,
                  extendFromAssetId: undefined
                }
              }
            : {})
        }
      })
      get().pushToast('info', 'Asset deleted.')
      return true
    }
    get().pushToast('error', res.error.message)
    return false
  },

  readAssetText: async (assetId) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) return null
    const res = await window.muse.assets.readText({ projectId: pid, assetId })
    return res.ok ? res.data.content : null
  },

  setSelectedAssetId: (assetId) => set({ selectedAssetId: assetId }),

  setActiveSubfolder: (subfolder, isManual = true) =>
    set({ activeSubfolder: subfolder, subfolderManuallyOverridden: isManual }),

  setActiveStudio: (studio) => {
    const s = get()
    const sanitized = sanitizeSelectedModels(s.selectedModelByStudio, s.models)
    set({
      activeStudio: studio,
      selectedModelByStudio: sanitized,
      activeSubfolder: DEFAULT_SUBFOLDER_BY_STUDIO[studio],
      subfolderManuallyOverridden: false
    })
  },

  setPrompt: (prompt) => set({ prompt }),

  reusePrompt: (text, label) => {
    set({ prompt: text })
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('muse:focus-composer'))
    }
    get().pushToast('info', label ? `Loaded ${label} into composer.` : 'Prompt loaded into composer.')
  },

  setPromptWithReasoningEnabled: (enabled) => set({ promptWithReasoningEnabled: enabled }),

  setPromptReasoningModelId: (modelId) => set({ promptReasoningModelId: modelId }),

  setOutputNameTemplate: (template) => set({ outputNameTemplate: template }),

  setOutputIterationCount: (count) =>
    set({ outputIterationCount: Math.max(1, Math.floor(count) || 1) }),

  resetOutputIterationCount: () => set({ outputIterationCount: 1 }),

  attachInput: (asset, switchToStudio) => {
    set((s) => {
      const exists = s.attachedInputs.some((a) => a.id === asset.id)
      const nextInputs = exists ? s.attachedInputs : [...s.attachedInputs, asset]
      const nextStudio = switchToStudio ?? s.activeStudio
      const nextSubfolder = switchToStudio
        ? DEFAULT_SUBFOLDER_BY_STUDIO[switchToStudio]
        : s.activeSubfolder
      return {
        attachedInputs: nextInputs,
        activeStudio: nextStudio,
        activeSubfolder: nextSubfolder,
        ...(switchToStudio ? { subfolderManuallyOverridden: false } : {})
      }
    })
    get().pushToast('info', `Attached "${asset.filename}" as input`)
  },

  detachInput: (assetId) => {
    set((s) => ({
      attachedInputs: s.attachedInputs.filter((a) => a.id !== assetId)
    }))
  },

  clearAttachedInputs: () => set({ attachedInputs: [] }),

  refreshModels: async () => {
    if (!window.muse) return
    const res = await window.muse.models.list()
    if (res.ok && res.data.length > 0) {
      set((s) => ({
        models: res.data,
        selectedModelByStudio: sanitizeSelectedModels(s.selectedModelByStudio, res.data)
      }))
    }
  },

  syncModels: async () => {
    if (!window.muse) return
    set({ isSyncingModels: true })
    try {
      const res = await window.muse.models.sync()
      if (res.ok) {
        set((s) => ({
          models: res.data,
          selectedModelByStudio: sanitizeSelectedModels(s.selectedModelByStudio, res.data)
        }))
        get().pushToast('success', `Synced ${res.data.length} models from Meta API.`)
      } else {
        get().pushToast('error', res.error.message)
      }
    } finally {
      set({ isSyncingModels: false })
    }
  },

  refreshApiStatus: async () => {
    if (!window.muse) return
    const res = await window.muse.models.getStatus()
    if (res.ok) {
      set({ apiStatus: res.data })
    }
  },

  setSelectedModel: (studio, modelId) => {
    set((s) => {
      const candidate = s.models.find((m) => m.id === modelId) ?? getBuiltinModel(modelId)
      const safeModelId = isModelValidForStudio(candidate, studio)
        ? modelId
        : DEFAULT_MODEL_BY_STUDIO[studio]
      const model = s.models.find((m) => m.id === safeModelId) ?? getBuiltinModel(safeModelId)
      const targetMode = studio
      const clamped = model && targetMode !== 'mixed'
        ? clampRunRequestParamsForModel(
            {
              projectId: s.activeProject?.id ?? '',
              studioMode: targetMode,
              modelId: safeModelId,
              prompt: '',
              inputAssetIds: [],
              reasoning: targetMode === 'reasoning' ? s.reasoningParams : undefined,
              image: targetMode === 'image' ? s.imageParams : undefined,
              video: targetMode === 'video' ? s.videoParams : undefined,
              voice: targetMode === 'voice' ? s.voiceParams : undefined,
              segment: targetMode === 'segment' ? s.segmentParams : undefined
            },
            model
          )
        : null

      return {
        selectedModelByStudio: {
          ...s.selectedModelByStudio,
          [studio]: safeModelId
        },
        ...(studio === s.activeStudio && !s.subfolderManuallyOverridden
          ? { activeSubfolder: DEFAULT_SUBFOLDER_BY_STUDIO[targetMode] }
          : {}),
        ...(clamped?.reasoning ? { reasoningParams: clamped.reasoning } : {}),
        ...(clamped?.image ? { imageParams: clamped.image } : {}),
        ...(clamped?.video ? { videoParams: clamped.video } : {}),
        ...(clamped?.voice ? { voiceParams: clamped.voice } : {}),
        ...(clamped?.segment ? { segmentParams: clamped.segment } : {})
      }
    })
    if (studio === 'reasoning' && window.muse) {
      const state = get()
      void window.muse.settings.update({ defaultModelId: state.selectedModelByStudio.reasoning })
    }
  },

  updateReasoningParams: (patch) =>
    set((s) => ({ reasoningParams: { ...s.reasoningParams, ...patch } })),
  updateImageParams: (patch) =>
    set((s) => ({ imageParams: { ...s.imageParams, ...patch } })),
  updateVideoParams: (patch) =>
    set((s) => ({ videoParams: { ...s.videoParams, ...patch } })),
  updateVoiceParams: (patch) =>
    set((s) => ({ voiceParams: { ...s.voiceParams, ...patch } })),
  updateSegmentParams: (patch) =>
    set((s) => ({ segmentParams: { ...s.segmentParams, ...patch } })),

  refreshRuns: async (projectId) => {
    const pid = projectId ?? get().activeProject?.id
    if (!pid || !window.muse) return
    const res = await window.muse.runs.list({ projectId: pid })
    if (get().activeProject?.id !== pid) return
    if (res.ok) {
      set({ runs: res.data })
    }
  },

  executeRun: async (overrides) => {
    const state = get()
    const project = state.activeProject
    if (!project) {
      state.pushToast('warning', 'Select a folder and create a project in the side panel first.')
      void state.setSidebarCollapsed(false)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('muse:focus-projects'))
      }
      return null
    }
    if (!state.keyStatus.configured) {
      state.pushToast('warning', 'Please configure your Meta Model API key first.')
      set({ apiKeyModalOpen: true })
      return null
    }
    if (!window.muse) return null

    const studioMode = overrides?.studioMode ?? state.activeStudio
    const modelId = overrides?.modelId ?? state.selectedModelByStudio[studioMode]
    const prompt = overrides?.prompt ?? state.prompt

    let resolvedAttachedInputs = state.attachedInputs
    if (overrides?.inputAssetIds === undefined) {
      const mentioned = extractMentionedAssets(prompt, state.assets, resolvedAttachedInputs)
      if (mentioned.length > 0) {
        resolvedAttachedInputs = [...resolvedAttachedInputs, ...mentioned]
        set({ attachedInputs: resolvedAttachedInputs })
      }
    }

    const inputAssetIds = overrides?.inputAssetIds ?? resolvedAttachedInputs.map((a) => a.id)
    const targetModel = state.models.find((m) => m.id === modelId) ?? getBuiltinModel(modelId)
    const effectiveStudioMode = studioMode
    const outputSubfolder =
      overrides?.outputSubfolder ??
      (state.subfolderManuallyOverridden && state.activeSubfolder
        ? state.activeSubfolder
        : DEFAULT_SUBFOLDER_BY_STUDIO[effectiveStudioMode])
    const isPromptRefinable =
      effectiveStudioMode !== 'reasoning' && targetModel?.capability !== 'reasoning'
    const fallbackReasoningModelId =
      state.models.find((m) => m.capability === 'reasoning' && m.availableInApi !== false)?.id ??
      DEFAULT_MODEL_BY_STUDIO.reasoning
    const reasoningModelId = state.promptReasoningModelId || fallbackReasoningModelId
    const promptWithReasoning =
      overrides?.promptWithReasoning !== undefined
        ? overrides.promptWithReasoning
        : isPromptRefinable && state.promptWithReasoningEnabled
          ? {
              enabled: true,
              modelId: reasoningModelId,
              ...(state.reasoningParams.reasoningEffort
                ? { reasoningEffort: state.reasoningParams.reasoningEffort }
                : {})
            }
          : undefined

    const usedTemplateOutputName =
      overrides?.outputName === undefined && state.outputNameTemplate.trim().length > 0
    const outputName =
      overrides?.outputName !== undefined
        ? overrides.outputName
        : usedTemplateOutputName
          ? resolveOutputName(state.outputNameTemplate, state.outputIterationCount)
          : undefined

    const request: RunRequest = {
      projectId: project.id,
      studioMode: effectiveStudioMode,
      modelId,
      prompt,
      inputAssetIds,
      outputSubfolder,
      outputName,
      promptWithReasoning,
      reasoning:
        effectiveStudioMode === 'reasoning' ? overrides?.reasoning ?? state.reasoningParams : undefined,
      image: effectiveStudioMode === 'image' ? overrides?.image ?? state.imageParams : undefined,
      video: effectiveStudioMode === 'video' ? overrides?.video ?? state.videoParams : undefined,
      voice: effectiveStudioMode === 'voice' ? overrides?.voice ?? state.voiceParams : undefined,
      segment:
        effectiveStudioMode === 'segment' ? overrides?.segment ?? state.segmentParams : undefined
    }

    set({
      isRunning: true,
      activeStreamText: '',
      activeStreamReasoning: '',
      activeRefinedPrompt: null
    })

    let res: Awaited<ReturnType<typeof window.muse.runs.execute>>
    try {
      res = await window.muse.runs.execute(request)
    } catch (err) {
      if (get().activeProject?.id === project.id) {
        set({ isRunning: false })
      }
      const message = err instanceof Error ? err.message : 'Run execution failed.'
      get().pushToast('error', message)
      return null
    }
    if (res.ok) {
      const record = res.data
      if (get().activeProject?.id !== project.id) {
        return record
      }
      set((s) => {
        const exists = s.runs.some((r) => r.id === record.id)
        const runs = exists
          ? s.runs.map((r) => (r.id === record.id ? record : r))
          : [record, ...s.runs]
        const finished =
          record.status === 'completed' ||
          record.status === 'failed' ||
          record.status === 'cancelled'
        return {
          runs,
          activeRunId: record.id,
          isRunning: finished ? false : s.isRunning,
          outputIterationCount: usedTemplateOutputName
            ? s.outputIterationCount + 1
            : s.outputIterationCount
        }
      })
      void get().refreshAssets(project.id)
      void get().refreshUsage(project.id)
      return record
    }

    if (get().activeProject?.id !== project.id) {
      return null
    }
    set({ isRunning: false })
    if (res.error.code === 'BUDGET_LIMIT_EXCEEDED') {
      void get().refreshUsage(project.id)
      get().pushToast('error', `API calls blocked locally: ${res.error.message}`)
    } else {
      get().pushToast('error', res.error.message)
    }
    return null
  },

  cancelActiveRun: async (runId) => {
    const targetId = runId ?? get().activeRunId
    if (!targetId || !window.muse) return
    const res = await window.muse.runs.cancel({ runId: targetId })
    if (res.ok) {
      set({ isRunning: false })
      get().pushToast('info', 'Run cancelled.')
    }
  },

  cancelRun: async (runId) => {
    if (!runId || !window.muse) return
    const res = await window.muse.runs.cancel({ runId })
    if (res.ok) {
      set((s) => ({
        isRunning: s.activeRunId === runId ? false : s.isRunning,
        runs: s.runs.map((r) => (r.id === runId ? { ...r, status: 'cancelled' } : r))
      }))
      get().pushToast('info', 'Run cancelled.')
    }
  },

  startRealtime: async (mode, options) => {
    const state = get()
    const project = state.activeProject
    if (!project) {
      state.pushToast('warning', 'Open a project folder first.')
      return false
    }
    if (!state.keyStatus.configured) {
      state.pushToast('warning', 'Configure your Meta Model API key first.')
      set({ apiKeyModalOpen: true })
      return false
    }
    if (!window.muse) return false

    const modelId =
      mode === 'realtime_voice'
        ? 'muse-realtime-voice-1.0'
        : state.selectedModelByStudio.voice || 'muse-voice-transcribe-1.0'

    set({ realtimeState: 'connecting', realtimeError: null })
    let res: Awaited<ReturnType<typeof window.muse.runs.realtimeStart>>
    try {
      res = await window.muse.runs.realtimeStart({
        projectId: project.id,
        modelId,
        mode,
        language: state.voiceParams.language,
        delegatedModelId: state.voiceParams.delegatedModelId,
        outputSubfolder:
          state.subfolderManuallyOverridden && state.activeSubfolder
            ? state.activeSubfolder
            : DEFAULT_SUBFOLDER_BY_STUDIO.voice,
        sampleRate: options?.sampleRate ?? state.voiceParams.sampleRate,
        ...(options?.mixedChatId ? { mixedChatId: options.mixedChatId } : {}),
        ...(options?.instructions ? { instructions: options.instructions } : {})
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to start realtime session.'
      set({ realtimeState: 'error', realtimeError: message })
      get().pushToast('error', message)
      return false
    }

    if (res.ok) {
      set({
        realtimeSessionId: res.data.sessionId,
        activeRunId: res.data.runId,
        realtimeState: res.data.state,
        realtimeError: null
      })
      return true
    }

    const errorMessage =
      res.error.code === 'BUDGET_LIMIT_EXCEEDED'
        ? `API calls blocked locally: ${res.error.message}`
        : res.error.message
    set({ realtimeState: 'error', realtimeError: errorMessage })
    if (res.error.code === 'BUDGET_LIMIT_EXCEEDED') {
      void get().refreshUsage(project.id)
    }
    get().pushToast('error', errorMessage)
    return false
  },

  sendRealtimeChunk: async (input) => {
    const sessionId = get().realtimeSessionId
    if (!sessionId || !window.muse) return
    try {
      await window.muse.runs.realtimeSend({
        sessionId,
        ...input
      })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to send realtime chunk.'
      get().pushToast('error', message)
    }
  },

  stopRealtime: async () => {
    const sessionId = get().realtimeSessionId
    if (!sessionId || !window.muse) {
      set({ realtimeState: 'idle', realtimeSessionId: null })
      return
    }
    set({ realtimeState: 'stopping' })
    try {
      const res = await window.muse.runs.realtimeStop({ sessionId })
      if (!res.ok) {
        get().pushToast('error', res.error.message)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to stop realtime session.'
      get().pushToast('error', message)
    } finally {
      set({ realtimeState: 'idle', realtimeSessionId: null })
    }
  },

  clearRealtimeTranscript: () => set({ realtimeTranscript: [], realtimeError: null }),

  handleStreamEvent: (event) => {
    const isActiveProject = !event.projectId || event.projectId === get().activeProject?.id

    set((s) => {
      if (event.projectId && event.projectId !== s.activeProject?.id) {
        return s
      }

      let nextStreamText = s.activeStreamText
      let nextStreamReasoning = s.activeStreamReasoning
      let nextRefinedPrompt = s.activeRefinedPrompt
      let nextIsRunning = s.isRunning
      let nextActiveRunId = s.activeRunId
      let nextRuns = s.runs
      let nextRealtimeState = s.realtimeState
      let nextRealtimeSessionId = s.realtimeSessionId
      let nextRealtimeError = s.realtimeError
      let nextRealtimeTranscript = s.realtimeTranscript
      let nextAssets = s.assets

      if (event.type === 'text_delta' && event.delta) {
        if (!s.activeRunId || event.runId === s.activeRunId) {
          nextActiveRunId = event.runId
          nextStreamText += event.delta
        }
      } else if (event.type === 'reasoning_delta' && event.reasoningDelta) {
        if (!s.activeRunId || event.runId === s.activeRunId) {
          nextActiveRunId = event.runId
          nextStreamReasoning += event.reasoningDelta
        }
      } else if (event.type === 'prompt_refined') {
        nextActiveRunId = event.runId
        if (event.refinedPrompt !== undefined) {
          nextRefinedPrompt = event.refinedPrompt
        }
        nextRuns = s.runs.map((r) =>
          r.id === event.runId
            ? {
                ...r,
                refinedPrompt: event.refinedPrompt ?? r.refinedPrompt,
                promptReasoningModelId: event.promptReasoningModelId ?? r.promptReasoningModelId,
                promptReasoningUsage: event.promptReasoningUsage ?? r.promptReasoningUsage,
                promptReasoningCostUsd: event.promptReasoningCostUsd ?? r.promptReasoningCostUsd,
                updatedAt: event.timestamp
              }
            : r
        )
      } else if (event.type === 'output_asset' && event.asset) {
        if (!s.assets.some((a) => a.id === event.asset!.id)) {
          nextAssets = [event.asset, ...s.assets]
        }
      } else if (event.type === 'realtime_transcript' && event.delta) {
        nextRealtimeTranscript = mergeRealtimeTranscript(
          s.realtimeTranscript,
          {
            sessionId: event.sessionId,
            runId: event.runId,
            text: event.delta,
            speaker: event.speaker,
            isFinal: event.isFinal,
            timestamp: event.timestamp
          },
          () => makeId('rt')
        )
      } else if (event.type === 'realtime_state') {
        const msg = (event.message ?? '').toLowerCase()
        if (event.status === 'streaming' || msg === 'connected' || msg.startsWith('connected')) {
          nextRealtimeState = 'connected'
          nextRealtimeError = null
        } else if (event.status === 'running' || msg === 'connecting' || msg.startsWith('connecting')) {
          nextRealtimeState = 'connecting'
        } else if (
          event.status === 'completed' ||
          event.status === 'cancelled' ||
          msg === 'closed' ||
          msg === 'idle' ||
          msg.includes('closed')
        ) {
          if (s.realtimeState !== 'error') {
            nextRealtimeState = 'idle'
          }
          nextRealtimeSessionId = null
        } else if (event.status === 'failed' || msg === 'error') {
          nextRealtimeState = 'error'
          nextRealtimeSessionId = null
          if (event.message && msg !== 'error') {
            nextRealtimeError = event.message
          }
        }
      } else if (event.type === 'error') {
        const isRealtimeError =
          (Boolean(event.sessionId) && event.sessionId === s.realtimeSessionId) ||
          event.runId === 'voice_realtime' ||
          s.realtimeState === 'connecting' ||
          s.realtimeState === 'connected'
        if (isRealtimeError) {
          const msg = event.error?.message || event.message || 'Realtime session error.'
          nextRealtimeState = 'error'
          nextRealtimeSessionId = null
          nextRealtimeError = msg
        }
      }

      if (event.run) {
        const exists = s.runs.some((r) => r.id === event.run!.id)
        nextRuns = exists
          ? s.runs.map((r) => (r.id === event.run!.id ? event.run! : r))
          : [event.run, ...s.runs]
      } else if (event.status || event.progress !== undefined || event.usage || event.costUsd !== undefined) {
        nextRuns = s.runs.map((r) =>
          r.id === event.runId
            ? {
                ...r,
                status: event.status ?? r.status,
                progress: event.progress ?? r.progress,
                usage: event.usage ?? r.usage,
                costUsd: event.costUsd ?? r.costUsd,
                updatedAt: event.timestamp
              }
            : r
        )
      }

      if (event.type === 'completed' || event.type === 'error' || event.type === 'cancelled') {
        if (s.activeRunId === event.runId || !s.activeRunId) {
          nextIsRunning = false
        }
      }

      return {
        activeRunId: nextActiveRunId,
        activeStreamText: nextStreamText,
        activeStreamReasoning: nextStreamReasoning,
        activeRefinedPrompt: nextRefinedPrompt,
        isRunning: nextIsRunning,
        runs: nextRuns,
        assets: nextAssets,
        realtimeState: nextRealtimeState,
        realtimeSessionId: nextRealtimeSessionId,
        realtimeError: nextRealtimeError,
        realtimeTranscript: nextRealtimeTranscript
      }
    })

    if (event.type === 'realtime_audio' && event.audioBase64 && isActiveProject) {
      const payload = {
        audioBase64: event.audioBase64,
        mimeType: event.mimeType,
        sessionId: event.sessionId
      }
      for (const listener of realtimeAudioListeners) {
        listener(payload)
      }
    } else if (event.type === 'realtime_interrupted' && isActiveProject) {
      const payload = { sessionId: event.sessionId }
      for (const listener of realtimeInterruptedListeners) {
        listener(payload)
      }
    }

    if (event.type === 'error' && event.error) {
      if (event.error.code === 'BUDGET_LIMIT_EXCEEDED') {
        void get().refreshUsage(event.projectId)
        get().pushToast('error', `API calls blocked locally: ${event.error.message}`)
      } else {
        get().pushToast('error', event.error.message)
      }
    } else if (event.type === 'retry' && event.message) {
      get().pushToast('warning', event.message)
    } else if (event.type === 'completed' && isActiveProject) {
      void get().refreshAssets(event.projectId)
      void get().refreshUsage(event.projectId)
    }
  },

  refreshUsage: async (projectId) => {
    if (!window.muse) return
    const pid = projectId !== undefined ? projectId : get().activeProject?.id ?? null
    const res = await window.muse.usage.getSummary({ projectId: pid })
    if (pid !== null && get().activeProject?.id !== pid) return
    if (res.ok) {
      set({ usageSummary: res.data })
    }
  },

  refreshUsageEntries: async (scope, limit = 100) => {
    if (!window.muse) return
    set({ isLoadingUsage: true })
    const activeProjectId = get().activeProject?.id ?? null
    const effectiveScope = scope ?? (activeProjectId ? get().usageScopeFilter : 'global')
    try {
      const res = await window.muse.usage.listEntries({
        scope: effectiveScope,
        projectId: effectiveScope === 'project' ? activeProjectId : null,
        limit
      })
      if (effectiveScope === 'project' && get().activeProject?.id !== activeProjectId) return
      if (res.ok) {
        set({ usageEntries: res.data })
      }
    } finally {
      set({ isLoadingUsage: false })
    }
  },

  setUsageScopeFilter: (scope) => {
    const effective = scope === 'project' && !get().activeProject ? 'global' : scope
    set({ usageScopeFilter: effective })
    void get().refreshUsageEntries(effective)
  },

  updateUsageBudget: async (input) => {
    if (!window.muse) {
      const message = 'IPC bridge unavailable'
      get().pushToast('error', message)
      return { ok: false, message }
    }
    const res = await window.muse.usage.updateBudget(input)
    if (res.ok) {
      set({ usageSummary: res.data })
      const summaryMsg =
        input.monthlyLimitUsd === null && input.currentMonthlyCostUsd === undefined
          ? 'Monthly spending limit cleared.'
          : 'Monthly budget updated.'
      get().pushToast('success', summaryMsg)
      return { ok: true }
    }
    get().pushToast('error', res.error.message)
    return { ok: false, message: res.error.message }
  },

  checkForUpdates: async () => {
    if (!window.muse) return null
    try {
      const res = await window.muse.updates.check()
      if (res.ok) {
        set({ updateStatus: res.data })
        return res.data
      }
      get().pushToast('error', res.error.message)
      return null
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to check for updates.'
      get().pushToast('error', message)
      return null
    }
  },

  installUpdate: async () => {
    if (!window.muse) return
    try {
      const res = await window.muse.updates.downloadAndInstall()
      if (res.ok) {
        set({ updateStatus: res.data })
        return
      }
      get().pushToast('error', res.error.message)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to install update.'
      get().pushToast('error', message)
    }
  },

  refreshMixedChats: async (projectId) => {
    const pid = projectId ?? get().activeProject?.id
    if (!pid || !window.muse) return
    set({ mixedLoading: true })
    try {
      const res = await window.muse.mixedChat.list({ projectId: pid })
      if (get().activeProject?.id !== pid) return
      if (res.ok) {
        set({ mixedChats: res.data })
      }
    } finally {
      if (get().activeProject?.id === pid) {
        set({ mixedLoading: false })
      }
    }
  },

  createMixedChat: async (title) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) {
      get().pushToast('warning', 'Open a project folder first.')
      return null
    }
    set({ mixedLoading: true })
    try {
      const res = await window.muse.mixedChat.create({
        projectId: pid,
        title,
        sparkModelId: get().selectedModelByStudio.mixed || DEFAULT_MODEL_BY_STUDIO.mixed
      })
      if (!res.ok) {
        get().pushToast('error', res.error.message)
        return null
      }
      const session = res.data
      set({
        activeMixedChat: session,
        activeMixedChatId: session.id,
        mixedStreamingMessageId: null
      })
      void get().refreshMixedChats(pid)
      return session
    } finally {
      set({ mixedLoading: false })
    }
  },

  selectMixedChat: async (chatId) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) return null
    set({ mixedLoading: true })
    try {
      const res = await window.muse.mixedChat.get({ projectId: pid, chatId })
      if (get().activeProject?.id !== pid) return null
      if (!res.ok) {
        get().pushToast('error', res.error.message)
        return null
      }
      set({
        activeMixedChat: res.data,
        activeMixedChatId: res.data.id,
        mixedStreamingMessageId: null
      })
      return res.data
    } finally {
      set({ mixedLoading: false })
    }
  },

  renameMixedChat: async (chatId, title) => {
    const pid = get().activeProject?.id
    const trimmed = title.trim()
    if (!pid || !trimmed || !window.muse) return
    const res = await window.muse.mixedChat.rename({ projectId: pid, chatId, title: trimmed })
    if (!res.ok) {
      get().pushToast('error', res.error.message)
      return
    }
    set((s) => ({
      mixedChats: s.mixedChats.map((c) => (c.id === chatId ? res.data : c)),
      activeMixedChat:
        s.activeMixedChat?.id === chatId
          ? { ...s.activeMixedChat, title: res.data.title, updatedAt: res.data.updatedAt }
          : s.activeMixedChat
    }))
  },

  deleteMixedChat: async (chatId) => {
    const pid = get().activeProject?.id
    if (!pid || !window.muse) return
    const res = await window.muse.mixedChat.delete({ projectId: pid, chatId })
    if (!res.ok) {
      get().pushToast('error', res.error.message)
      return
    }
    set((s) => {
      const deletingActive = s.activeMixedChatId === chatId
      return {
        mixedChats: s.mixedChats.filter((c) => c.id !== chatId),
        ...(deletingActive
          ? { activeMixedChat: null, activeMixedChatId: null, mixedStreamingMessageId: null }
          : {})
      }
    })
  },

  sendMixedMessage: async (text, attachmentAssetIds) => {
    const state = get()
    const pid = state.activeProject?.id
    if (!pid || !window.muse) {
      state.pushToast('warning', 'Open a project folder first.')
      return false
    }
    if (!state.keyStatus.configured) {
      state.pushToast('warning', 'Please configure your Meta Model API key first.')
      set({ apiKeyModalOpen: true })
      return false
    }
    let chatId = state.activeMixedChatId
    if (!chatId) {
      const created = await state.createMixedChat()
      if (!created) return false
      chatId = created.id
    }
    try {
      const resolvedAttachmentIds = attachmentAssetIds ?? state.attachedInputs.map((a) => a.id)
      const res = await window.muse.mixedChat.send({
        projectId: pid,
        chatId,
        text,
        ...(resolvedAttachmentIds.length > 0 ? { attachmentAssetIds: resolvedAttachmentIds } : {}),
        sparkModelId: state.selectedModelByStudio.mixed || DEFAULT_MODEL_BY_STUDIO.mixed,
        reasoningEffort: state.reasoningParams.reasoningEffort,
        ...(state.reasoningParams.temperature !== undefined
          ? { temperature: state.reasoningParams.temperature }
          : {}),
        ...(state.reasoningParams.maxTokens !== undefined
          ? { maxTokens: state.reasoningParams.maxTokens }
          : {})
      })
      if (res.ok) {
        const lastStreaming = [...res.data.messages]
          .reverse()
          .find((m) => m.role === 'assistant' && m.status === 'streaming')
        set({
          activeMixedChat: res.data,
          activeMixedChatId: res.data.id,
          mixedStreamingMessageId: lastStreaming?.id ?? get().mixedStreamingMessageId
        })
        void get().refreshMixedChats(pid)
        return true
      } else {
        get().pushToast('error', res.error.message)
        return false
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to send message.'
      get().pushToast('error', message)
      return false
    }
  },

  answerMixedQuestions: async (messageId, answers) => {
    const state = get()
    const pid = state.activeProject?.id
    const chatId = state.activeMixedChatId
    if (!pid || !chatId || !window.muse) return
    try {
      const res = await window.muse.mixedChat.answer({
        projectId: pid,
        chatId,
        messageId,
        answers,
        sparkModelId: state.selectedModelByStudio.mixed || DEFAULT_MODEL_BY_STUDIO.mixed,
        reasoningEffort: state.reasoningParams.reasoningEffort,
        ...(state.reasoningParams.temperature !== undefined
          ? { temperature: state.reasoningParams.temperature }
          : {}),
        ...(state.reasoningParams.maxTokens !== undefined
          ? { maxTokens: state.reasoningParams.maxTokens }
          : {})
      })
      if (res.ok) {
        set({ activeMixedChat: res.data })
      } else {
        get().pushToast('error', res.error.message)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to submit answers.'
      get().pushToast('error', message)
    }
  },

  retryMixedGeneration: async (messageId, generationId) => {
    const state = get()
    const pid = state.activeProject?.id
    const chatId = state.activeMixedChatId
    if (!pid || !chatId || !window.muse) return
    try {
      const res = await window.muse.mixedChat.retryGeneration({
        projectId: pid,
        chatId,
        messageId,
        generationId
      })
      if (res.ok) {
        set({ activeMixedChat: res.data })
      } else {
        get().pushToast('error', res.error.message)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to retry generation.'
      get().pushToast('error', message)
    }
  },

  cancelMixedTurn: async () => {
    const pid = get().activeProject?.id
    const chatId = get().activeMixedChatId
    if (!pid || !chatId || !window.muse) return
    try {
      await window.muse.mixedChat.cancel({ projectId: pid, chatId })
    } finally {
      set({ mixedStreamingMessageId: null })
    }
  },

  appendMixedVoiceTurn: async (input) => {
    const project = get().activeProject
    const trimmed = input.text.trim()
    if (!project || !trimmed || !window.muse) return null
    try {
      const res = await window.muse.mixedChat.appendVoiceTurn({
        projectId: project.id,
        chatId: input.chatId,
        role: input.role,
        text: trimmed,
        modelId: input.modelId ?? 'muse-realtime-voice-1.0'
      })
      if (res.ok) {
        set((s) => ({
          activeMixedChat:
            s.activeMixedChat?.id === res.data.id ? res.data : s.activeMixedChat
        }))
        void get().refreshMixedChats(project.id)
        return res.data
      }
    } catch {
      // Non-fatal: voice transcript remains visible in the voice panel
    }
    return null
  },

  handleMixedChatEvent: (event) => {
    set((s) => {
      if (event.projectId !== s.activeProject?.id) return s

      let nextChats = s.mixedChats
      if (event.summary) {
        const exists = s.mixedChats.some((c) => c.id === event.summary!.id)
        nextChats = exists
          ? s.mixedChats.map((c) => (c.id === event.summary!.id ? event.summary! : c))
          : [event.summary, ...s.mixedChats]
      }

      if (!s.activeMixedChat || event.chatId !== s.activeMixedChat.id) {
        return { mixedChats: nextChats }
      }

      let messages = s.activeMixedChat.messages
      let streamingId = s.mixedStreamingMessageId

      const ensureMessage = (msgId: string): MixedChatMessage[] => {
        if (messages.some((m) => m.id === msgId)) return messages
        return [
          ...messages,
          {
            id: msgId,
            chatId: event.chatId,
            role: 'assistant',
            createdAt: new Date().toISOString(),
            text: '',
            reasoningText: '',
            status: 'streaming'
          }
        ]
      }

      if (event.type === 'chat_updated' && event.message) {
        if (!messages.some((m) => m.id === event.message!.id)) {
          messages = [...messages, event.message]
        }
      } else if (event.type === 'assistant_delta' && event.messageId && event.delta) {
        messages = ensureMessage(event.messageId).map((m) =>
          m.id === event.messageId ? { ...m, text: (m.text ?? '') + event.delta } : m
        )
        streamingId = event.messageId
      } else if (event.type === 'reasoning_delta' && event.messageId && event.delta) {
        messages = ensureMessage(event.messageId).map((m) =>
          m.id === event.messageId
            ? { ...m, reasoningText: (m.reasoningText ?? '') + event.delta }
            : m
        )
        streamingId = event.messageId
      } else if (event.type === 'questions_ready' && event.messageId && event.questions) {
        messages = ensureMessage(event.messageId).map((m) =>
          m.id === event.messageId ? { ...m, questions: event.questions } : m
        )
      } else if (event.type === 'generation_added' && event.messageId && event.generation) {
        messages = ensureMessage(event.messageId).map((m) => {
          if (m.id !== event.messageId) return m
          const existing = m.generations ?? []
          const next = existing.some((g) => g.id === event.generation!.id)
            ? existing.map((g) => (g.id === event.generation!.id ? event.generation! : g))
            : [...existing, event.generation!]
          return { ...m, generations: next }
        })
      } else if (event.type === 'generation_update' && event.messageId && event.generation) {
        messages = messages.map((m) => {
          if (m.id !== event.messageId) return m
          const existing = m.generations ?? []
          return {
            ...m,
            generations: existing.map((g) =>
              g.id === event.generation!.id ? event.generation! : g
            )
          }
        })
      } else if (event.type === 'turn_completed') {
        if (event.message) {
          const exists = messages.some((m) => m.id === event.message!.id)
          messages = exists
            ? messages.map((m) => (m.id === event.message!.id ? event.message! : m))
            : [...messages, event.message]
        }
        streamingId = null
      } else if (event.type === 'turn_error') {
        if (event.messageId) {
          messages = messages.map((m) =>
            m.id === event.messageId ? { ...m, status: 'failed', error: event.error } : m
          )
        }
        streamingId = null
      }

      return {
        mixedChats: nextChats,
        activeMixedChat: { ...s.activeMixedChat, messages },
        mixedStreamingMessageId: streamingId
      }
    })

    if (event.type === 'turn_error' && event.error) {
      get().pushToast('error', event.error.message)
    } else if (event.type === 'generation_update' && event.generation?.status === 'completed') {
      void get().refreshAssets(event.projectId)
      void get().refreshUsage(event.projectId)
    }
  },

  startVideoExtend: (assetId) => {
    const asset = get().assets.find((a) => a.id === assetId)
    if (!asset) {
      get().pushToast('warning', 'Source video asset not found.')
      return
    }
    set((s) => {
      const exists = s.attachedInputs.some((a) => a.id === asset.id)
      return {
        attachedInputs: exists ? s.attachedInputs : [...s.attachedInputs, asset],
        activeStudio: 'video',
        activeSubfolder: DEFAULT_SUBFOLDER_BY_STUDIO.video,
        subfolderManuallyOverridden: false,
        videoParams: {
          ...s.videoParams,
          mode: 'extend',
          extendFromAssetId: asset.id
        }
      }
    })
    get().pushToast('info', `Extending "${asset.filename}" — enter a continuation prompt.`)
  }
}))
