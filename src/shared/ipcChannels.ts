import type { InternalPromptId, InternalPromptInfo } from './internalPrompts'
import type {
  ApiKeyStatus,
  ApiStatusInfo,
  AppSettings,
  AppSettingsPatch,
  AssetRef,
  AssetsUpdatedEvent,
  AssetTextContent,
  ConnectionTestResult,
  IpcResult,
  MixedChatEvent,
  MixedChatSession,
  MixedChatSummary,
  ModelInfo,
  ProjectsChangedEvent,
  ProjectSummary,
  ReasoningEffort,
  RealtimeSendRequest,
  RealtimeStartRequest,
  RealtimeStartResult,
  RealtimeStopRequest,
  RunRecord,
  RunRequest,
  RunStreamEvent,
  UpdateUsageBudgetRequest,
  UpdateStatus,
  UsageLedgerEntry,
  UsageSummary,
  WorkspaceProjectsState
} from './types'

/**
 * Typed IPC invoke channel constants (renderer -> main).
 */
export const IPC_CHANNELS = {
  // Auth (strict write-only hidden API key)
  AUTH_GET_KEY_STATUS: 'auth:getKeyStatus',
  AUTH_REPLACE_KEY: 'auth:replaceKey',
  AUTH_CLEAR_KEY: 'auth:clearKey',
  AUTH_TEST_CONNECTION: 'auth:testConnection',

  // Projects
  PROJECTS_GET_WORKSPACE: 'projects:getWorkspace',
  PROJECTS_SELECT_WORKSPACE_FOLDER: 'projects:selectWorkspaceFolder',
  PROJECTS_SET_WORKSPACE_FOLDER: 'projects:setWorkspaceFolder',
  PROJECTS_CREATE_IN_WORKSPACE: 'projects:createInWorkspace',
  PROJECTS_REVEAL_WORKSPACE_FOLDER: 'projects:revealWorkspaceFolder',
  PROJECTS_LIST_RECENT: 'projects:listRecent',
  PROJECTS_OPEN_DIALOG: 'projects:openDialog',
  PROJECTS_OPEN: 'projects:open',
  PROJECTS_CREATE: 'projects:create',
  PROJECTS_CLOSE: 'projects:close',
  PROJECTS_REVEAL_FOLDER: 'projects:revealFolder',
  PROJECTS_REMOVE_RECENT: 'projects:removeRecent',

  // Assets
  ASSETS_LIST: 'assets:list',
  ASSETS_IMPORT_DIALOG: 'assets:importDialog',
  ASSETS_IMPORT_PATHS: 'assets:importPaths',
  ASSETS_ADD_TEXT_REFERENCE: 'assets:addTextReference',
  ASSETS_PROMOTE_OUTPUT_TO_REFERENCE: 'assets:promoteOutputToReference',
  ASSETS_LIST_SUBFOLDERS: 'assets:listSubfolders',
  ASSETS_CREATE_SUBFOLDER: 'assets:createSubfolder',
  ASSETS_REVEAL: 'assets:reveal',
  ASSETS_DELETE: 'assets:delete',
  ASSETS_RENAME: 'assets:rename',
  ASSETS_READ_TEXT: 'assets:readText',

  // Models
  MODELS_LIST: 'models:list',
  MODELS_SYNC: 'models:sync',
  MODELS_GET_STATUS: 'models:getStatus',

  // Runs
  RUNS_EXECUTE: 'runs:execute',
  RUNS_CANCEL: 'runs:cancel',
  RUNS_LIST: 'runs:list',
  RUNS_GET: 'runs:get',
  RUNS_REALTIME_START: 'runs:realtimeStart',
  RUNS_REALTIME_SEND: 'runs:realtimeSend',
  RUNS_REALTIME_STOP: 'runs:realtimeStop',

  // Usage
  USAGE_GET_SUMMARY: 'usage:getSummary',
  USAGE_LIST_ENTRIES: 'usage:listEntries',
  USAGE_UPDATE_BUDGET: 'usage:updateBudget',

  // Settings
  SETTINGS_GET: 'settings:get',
  SETTINGS_UPDATE: 'settings:update',

  // Internal Prompts
  PROMPTS_LIST: 'prompts:list',
  PROMPTS_SET_CUSTOM: 'prompts:setCustom',
  PROMPTS_RESET: 'prompts:reset',

  // Updates
  UPDATES_GET_STATUS: 'updates:getStatus',
  UPDATES_CHECK: 'updates:check',
  UPDATES_DOWNLOAD_AND_INSTALL: 'updates:downloadAndInstall',

  // Mixed Spark Chat
  MIXED_CHAT_LIST: 'mixedChat:list',
  MIXED_CHAT_GET: 'mixedChat:get',
  MIXED_CHAT_CREATE: 'mixedChat:create',
  MIXED_CHAT_RENAME: 'mixedChat:rename',
  MIXED_CHAT_DELETE: 'mixedChat:delete',
  MIXED_CHAT_SEND: 'mixedChat:send',
  MIXED_CHAT_ANSWER: 'mixedChat:answer',
  MIXED_CHAT_RETRY_GEN: 'mixedChat:retryGeneration',
  MIXED_CHAT_CANCEL: 'mixedChat:cancel',
  MIXED_CHAT_APPEND_VOICE_TURN: 'mixedChat:appendVoiceTurn'
} as const

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS]

/**
 * Typed IPC push event channel constants (main -> renderer).
 */
export const IPC_EVENTS = {
  PROJECTS_CHANGED: 'projects:changed',
  ASSETS_UPDATED: 'assets:updated',
  RUNS_STREAM_EVENT: 'runs:streamEvent',
  USAGE_UPDATED: 'usage:updated',
  UPDATES_STATUS: 'updates:status',
  MIXED_CHAT_EVENT: 'mixedChat:event'
} as const

export type IpcEventChannel = (typeof IPC_EVENTS)[keyof typeof IPC_EVENTS]

export type UnsubscribeFn = () => void

/**
 * Safe, typed contextBridge API exposed at `window.muse`.
 * Strict security invariant: NO method returns raw API key, prefix, suffix, mask, or length.
 */
export interface MuseApi {
  auth: {
    getKeyStatus(): Promise<IpcResult<ApiKeyStatus>>
    replaceKey(apiKey: string): Promise<IpcResult<ApiKeyStatus>>
    clearKey(): Promise<IpcResult<ApiKeyStatus>>
    testConnection(): Promise<IpcResult<ConnectionTestResult>>
  }
  projects: {
    getWorkspace(): Promise<IpcResult<WorkspaceProjectsState>>
    selectWorkspaceFolder(): Promise<IpcResult<WorkspaceProjectsState | null>>
    setWorkspaceFolder(rootPath: string): Promise<IpcResult<WorkspaceProjectsState>>
    createInWorkspace(name: string): Promise<IpcResult<ProjectSummary>>
    revealWorkspaceFolder(): Promise<IpcResult<boolean>>
    listRecent(): Promise<IpcResult<ProjectSummary[]>>
    openDialog(): Promise<IpcResult<ProjectSummary | null>>
    open(rootPath: string): Promise<IpcResult<ProjectSummary>>
    create(input: { rootPath: string; name?: string }): Promise<IpcResult<ProjectSummary>>
    close(): Promise<IpcResult<null>>
    revealFolder(projectId?: string): Promise<IpcResult<boolean>>
    removeRecent(projectId: string): Promise<IpcResult<ProjectSummary[]>>
    onChanged(listener: (event: ProjectsChangedEvent) => void): UnsubscribeFn
  }
  assets: {
    list(input: { projectId: string }): Promise<IpcResult<AssetRef[]>>
    importDialog(input: { projectId: string }): Promise<IpcResult<AssetRef[]>>
    importPaths(input: { projectId: string; paths: string[] }): Promise<IpcResult<AssetRef[]>>
    addTextReference(input: {
      projectId: string
      title: string
      content: string
    }): Promise<IpcResult<AssetRef>>
    promoteOutputToReference(input: {
      projectId: string
      assetId: string
    }): Promise<IpcResult<AssetRef>>
    listSubfolders(input: { projectId: string }): Promise<IpcResult<string[]>>
    createSubfolder(input: {
      projectId: string
      subfolder: string
    }): Promise<IpcResult<string[]>>
    reveal(input: { projectId: string; assetId: string }): Promise<IpcResult<boolean>>
    delete(input: { projectId: string; assetId: string }): Promise<IpcResult<boolean>>
    renameAsset(input: {
      projectId: string
      assetId: string
      newName: string
    }): Promise<IpcResult<AssetRef>>
    readText(input: { projectId: string; assetId: string }): Promise<IpcResult<AssetTextContent>>
    getPathForFile(file: File): string
    onUpdated(listener: (event: AssetsUpdatedEvent) => void): UnsubscribeFn
  }
  models: {
    list(): Promise<IpcResult<ModelInfo[]>>
    sync(): Promise<IpcResult<ModelInfo[]>>
    getStatus(): Promise<IpcResult<ApiStatusInfo>>
  }
  runs: {
    execute(request: RunRequest): Promise<IpcResult<RunRecord>>
    cancel(input: { runId: string }): Promise<IpcResult<boolean>>
    list(input: { projectId: string }): Promise<IpcResult<RunRecord[]>>
    get(input: { projectId: string; runId: string }): Promise<IpcResult<RunRecord>>
    realtimeStart(request: RealtimeStartRequest): Promise<IpcResult<RealtimeStartResult>>
    realtimeSend(request: RealtimeSendRequest): Promise<IpcResult<boolean>>
    realtimeStop(request: RealtimeStopRequest): Promise<IpcResult<boolean>>
    onStreamEvent(listener: (event: RunStreamEvent) => void): UnsubscribeFn
  }
  usage: {
    getSummary(input?: { projectId?: string | null }): Promise<IpcResult<UsageSummary>>
    listEntries(input?: {
      scope?: 'project' | 'global'
      projectId?: string | null
      limit?: number
    }): Promise<IpcResult<UsageLedgerEntry[]>>
    updateBudget(input: UpdateUsageBudgetRequest): Promise<IpcResult<UsageSummary>>
    onUpdated(listener: (summary: UsageSummary) => void): UnsubscribeFn
  }
  settings: {
    get(): Promise<IpcResult<AppSettings>>
    update(patch: AppSettingsPatch): Promise<IpcResult<AppSettings>>
  }
  prompts: {
    list(): Promise<IpcResult<InternalPromptInfo[]>>
    setCustom(input: {
      id: InternalPromptId
      content: string
      baseVersion?: number
    }): Promise<IpcResult<InternalPromptInfo[]>>
    reset(input: { id: InternalPromptId }): Promise<IpcResult<InternalPromptInfo[]>>
  }
  updates: {
    getStatus(): Promise<IpcResult<UpdateStatus>>
    check(): Promise<IpcResult<UpdateStatus>>
    downloadAndInstall(): Promise<IpcResult<UpdateStatus>>
    onStatus(listener: (status: UpdateStatus) => void): UnsubscribeFn
  }
  mixedChat: {
    list(input: { projectId: string }): Promise<IpcResult<MixedChatSummary[]>>
    get(input: { projectId: string; chatId: string }): Promise<IpcResult<MixedChatSession>>
    create(input: {
      projectId: string
      title?: string
      sparkModelId?: string
      systemPrompt?: string
    }): Promise<IpcResult<MixedChatSession>>
    rename(input: {
      projectId: string
      chatId: string
      title: string
    }): Promise<IpcResult<MixedChatSummary>>
    delete(input: { projectId: string; chatId: string }): Promise<IpcResult<boolean>>
    send(input: {
      projectId: string
      chatId: string
      text: string
      attachmentAssetIds?: string[]
      sparkModelId?: string
      reasoningEffort?: ReasoningEffort
      temperature?: number
      maxTokens?: number
    }): Promise<IpcResult<MixedChatSession>>
    answer(input: {
      projectId: string
      chatId: string
      messageId: string
      answers: Record<string, string | string[]>
      sparkModelId?: string
      reasoningEffort?: ReasoningEffort
      temperature?: number
      maxTokens?: number
    }): Promise<IpcResult<MixedChatSession>>
    retryGeneration(input: {
      projectId: string
      chatId: string
      messageId: string
      generationId: string
    }): Promise<IpcResult<MixedChatSession>>
    cancel(input: { projectId: string; chatId: string }): Promise<IpcResult<boolean>>
    appendVoiceTurn(input: {
      projectId: string
      chatId: string
      role: 'user' | 'assistant'
      text: string
      modelId?: string
    }): Promise<IpcResult<MixedChatSession>>
    onEvent(listener: (event: MixedChatEvent) => void): UnsubscribeFn
  }
}
