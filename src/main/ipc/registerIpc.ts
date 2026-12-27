import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { ZodError, type z } from 'zod'
import { buildInternalPromptViewModels } from '@shared/internalPrompts'
import { IPC_CHANNELS, IPC_EVENTS } from '@shared/ipcChannels'
import {
  AppSettingsPatchSchema,
  AssetsAddTextReferenceInputSchema,
  AssetsAssetInputSchema,
  RenameAssetRequestSchema,
  AssetsCreateSubfolderInputSchema,
  AssetsImportPathsInputSchema,
  AssetsProjectInputSchema,
  AuthReplaceKeyInputSchema,
  MixedChatAnswerInputSchema,
  MixedChatAppendVoiceTurnInputSchema,
  MixedChatCancelInputSchema,
  MixedChatCreateInputSchema,
  MixedChatDeleteInputSchema,
  MixedChatGetInputSchema,
  MixedChatListInputSchema,
  MixedChatRenameInputSchema,
  MixedChatRetryGenInputSchema,
  MixedChatSendInputSchema,
  ProjectsCreateInputSchema,
  ProjectsCreateInWorkspaceInputSchema,
  ProjectsOpenInputSchema,
  ProjectsRemoveRecentInputSchema,
  ProjectsRevealFolderInputSchema,
  ProjectsSetWorkspaceFolderInputSchema,
  PromptsResetInputSchema,
  PromptsSetCustomInputSchema,
  RealtimeSendRequestSchema,
  RealtimeStartRequestSchema,
  RealtimeStopRequestSchema,
  RunRequestSchema,
  RunsCancelInputSchema,
  RunsGetInputSchema,
  RunsListInputSchema,
  UpdateUsageBudgetRequestSchema,
  UsageGetSummaryInputSchema,
  UsageListEntriesInputSchema
} from '@shared/ipcSchemas'
import type { IpcErrorCode, IpcResult } from '@shared/types'
import { MetaApiError } from '../api/httpClient'
import { MixedChatOrchestrator } from '../mixed/mixedChatOrchestrator'
import { MixedChatStore } from '../mixed/mixedChatStore'
import type { RunOrchestrator } from '../runs/runOrchestrator'
import { redactError, redactSecrets } from '../security/redact'
import { SecretVaultError, type SecretVault } from '../security/secretVault'
import type { SettingsStore } from '../storage/settingsStore'
import { BudgetLimitExceededError, type UsageLedger } from '../storage/usageLedger'
import type { UpdateManager } from '../updates/updateManager'
import { AssetManagerError, type AssetManager } from '../workspace/assetManager'
import { PathGuardError } from '../workspace/pathGuard'
import { ProjectManagerError, type ProjectManager } from '../workspace/projectManager'

export interface RegisterIpcDeps {
  getWindow: () => BrowserWindow | null
  secretVault: SecretVault
  settingsStore: SettingsStore
  projectManager: ProjectManager
  assetManager: AssetManager
  usageLedger: UsageLedger
  runOrchestrator: RunOrchestrator
  updateManager: UpdateManager
}

function getAllowedDevOrigin(): string | null {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (!devUrl) return null
  try {
    return new URL(devUrl).origin
  } catch {
    return null
  }
}

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const frame = event.senderFrame
  if (!frame) {
    throw new IpcSecurityError('UNAUTHORIZED', 'Missing IPC sender frame.')
  }

  const rawUrl = frame.url
  if (!rawUrl) {
    throw new IpcSecurityError('UNAUTHORIZED', 'Missing IPC sender URL.')
  }

  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new IpcSecurityError('UNAUTHORIZED', 'Invalid IPC sender URL.')
  }

  if (parsed.protocol === 'file:') {
    try {
      const targetPath = resolve(fileURLToPath(parsed))
      const allowedIndexPath = resolve(join(__dirname, '../renderer/index.html'))
      const allowed =
        process.platform === 'win32'
          ? targetPath.toLowerCase() === allowedIndexPath.toLowerCase()
          : targetPath === allowedIndexPath
      if (allowed) {
        return
      }
    } catch {
      // fall through to throw UNAUTHORIZED
    }
    throw new IpcSecurityError('UNAUTHORIZED', 'Untrusted IPC sender file path.')
  }

  const allowedDevOrigin = getAllowedDevOrigin()
  if (allowedDevOrigin && parsed.origin === allowedDevOrigin) {
    return
  }

  throw new IpcSecurityError('UNAUTHORIZED', 'Untrusted IPC sender origin.')
}

class IpcSecurityError extends Error {
  readonly code: IpcErrorCode

  constructor(code: IpcErrorCode, message: string) {
    super(message)
    this.name = 'IpcSecurityError'
    this.code = code
  }
}

function mapErrorToResult(error: unknown): {
  ok: false
  error: { code: IpcErrorCode; message: string; statusCode?: number }
} {
  if (error instanceof ZodError) {
    const firstIssue = error.issues[0]
    const pathPrefix = firstIssue?.path.length ? `${firstIssue.path.join('.')}: ` : ''
    const detail = firstIssue ? `${pathPrefix}${firstIssue.message}` : 'Invalid request payload.'
    return {
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: redactSecrets(detail)
      }
    }
  }

  if (error instanceof IpcSecurityError) {
    return {
      ok: false,
      error: {
        code: error.code,
        message: redactSecrets(error.message)
      }
    }
  }

  if (
    error instanceof SecretVaultError ||
    error instanceof PathGuardError ||
    error instanceof ProjectManagerError ||
    error instanceof AssetManagerError
  ) {
    return {
      ok: false,
      error: {
        code: error.code,
        message: redactSecrets(error.message)
      }
    }
  }

  if (
    error instanceof BudgetLimitExceededError ||
    (typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: unknown }).code === 'BUDGET_LIMIT_EXCEEDED')
  ) {
    return {
      ok: false,
      error: {
        code: 'BUDGET_LIMIT_EXCEEDED',
        message: redactSecrets(error instanceof Error ? error.message : String(error))
      }
    }
  }

  if (error instanceof MetaApiError) {
    return {
      ok: false,
      error: {
        code: error.code,
        message: redactSecrets(error.message),
        ...(error.statusCode !== undefined ? { statusCode: error.statusCode } : {})
      }
    }
  }

  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message: redactError(error)
    }
  }
}

function parseInput<T extends z.ZodTypeAny>(schema: T, raw: unknown): z.infer<T> {
  return schema.parse(raw)
}

function sendToRenderer(getWindow: () => BrowserWindow | null, channel: string, payload: unknown): void {
  const win = getWindow()
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) {
    return
  }
  win.webContents.send(channel, payload)
}

/**
 * Registers all typed IPC invoke handlers and push-event forwarders.
 * Returns a cleanup function that removes handlers and unsubscribes listeners.
 */
export function registerIpc(deps: RegisterIpcDeps): () => void {
  const {
    getWindow,
    secretVault,
    settingsStore,
    projectManager,
    assetManager,
    usageLedger,
    runOrchestrator,
    updateManager
  } = deps

  const registeredChannels: string[] = []

  const handle = <T>(
    channel: string,
    handler: (rawInput: unknown, event: IpcMainInvokeEvent) => Promise<T> | T
  ): void => {
    ipcMain.removeHandler(channel)
    ipcMain.handle(channel, async (event, rawInput: unknown): Promise<IpcResult<T>> => {
      try {
        assertTrustedSender(event)
        const data = await handler(rawInput, event)
        return { ok: true, data }
      } catch (error) {
        return mapErrorToResult(error)
      }
    })
    registeredChannels.push(channel)
  }

  // -------------------------------------------------------------------------
  // Auth (strict write-only hidden API key)
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.AUTH_GET_KEY_STATUS, () => secretVault.getStatus())

  handle(IPC_CHANNELS.AUTH_REPLACE_KEY, (raw) => {
    const { apiKey } = parseInput(AuthReplaceKeyInputSchema, raw)
    return secretVault.replaceKey(apiKey)
  })

  handle(IPC_CHANNELS.AUTH_CLEAR_KEY, () => secretVault.clearKey())

  handle(IPC_CHANNELS.AUTH_TEST_CONNECTION, () => runOrchestrator.testConnection())

  // -------------------------------------------------------------------------
  // Projects
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.PROJECTS_GET_WORKSPACE, () => projectManager.getWorkspaceState())

  handle(IPC_CHANNELS.PROJECTS_SELECT_WORKSPACE_FOLDER, () =>
    projectManager.selectWorkspaceFolder(getWindow() ?? undefined)
  )

  handle(IPC_CHANNELS.PROJECTS_SET_WORKSPACE_FOLDER, (raw) => {
    const { rootPath } = parseInput(ProjectsSetWorkspaceFolderInputSchema, raw)
    return projectManager.setWorkspaceFolder(rootPath)
  })

  handle(IPC_CHANNELS.PROJECTS_CREATE_IN_WORKSPACE, (raw) => {
    const { name } = parseInput(ProjectsCreateInWorkspaceInputSchema, raw)
    return projectManager.createInWorkspace(name)
  })

  handle(IPC_CHANNELS.PROJECTS_REVEAL_WORKSPACE_FOLDER, () =>
    projectManager.revealWorkspaceFolder()
  )

  handle(IPC_CHANNELS.PROJECTS_LIST_RECENT, () => projectManager.listRecent())

  handle(IPC_CHANNELS.PROJECTS_OPEN_DIALOG, () =>
    projectManager.openDialog(getWindow() ?? undefined)
  )

  handle(IPC_CHANNELS.PROJECTS_OPEN, (raw) => {
    const { rootPath } = parseInput(ProjectsOpenInputSchema, raw)
    return projectManager.open(rootPath)
  })

  handle(IPC_CHANNELS.PROJECTS_CREATE, (raw) => {
    const { rootPath, name } = parseInput(ProjectsCreateInputSchema, raw)
    return projectManager.create(rootPath, name)
  })

  handle(IPC_CHANNELS.PROJECTS_CLOSE, async () => {
    await projectManager.close()
    return null
  })

  handle(IPC_CHANNELS.PROJECTS_REVEAL_FOLDER, (raw) => {
    const parsed = parseInput(ProjectsRevealFolderInputSchema, raw)
    return projectManager.revealFolder(parsed?.projectId)
  })

  handle(IPC_CHANNELS.PROJECTS_REMOVE_RECENT, (raw) => {
    const { projectId } = parseInput(ProjectsRemoveRecentInputSchema, raw)
    return projectManager.removeRecent(projectId)
  })

  // -------------------------------------------------------------------------
  // Assets
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.ASSETS_LIST, (raw) => {
    const { projectId } = parseInput(AssetsProjectInputSchema, raw)
    return assetManager.listAssets(projectId)
  })

  handle(IPC_CHANNELS.ASSETS_IMPORT_DIALOG, (raw) => {
    const { projectId } = parseInput(AssetsProjectInputSchema, raw)
    return assetManager.importDialog(projectId, getWindow() ?? undefined)
  })

  handle(IPC_CHANNELS.ASSETS_IMPORT_PATHS, (raw) => {
    const { projectId, paths } = parseInput(AssetsImportPathsInputSchema, raw)
    return assetManager.importPaths(projectId, paths)
  })

  handle(IPC_CHANNELS.ASSETS_ADD_TEXT_REFERENCE, (raw) => {
    const { projectId, title, content } = parseInput(AssetsAddTextReferenceInputSchema, raw)
    return assetManager.addTextReference(projectId, title, content)
  })

  handle(IPC_CHANNELS.ASSETS_PROMOTE_OUTPUT_TO_REFERENCE, (raw) => {
    const { projectId, assetId } = parseInput(AssetsAssetInputSchema, raw)
    return assetManager.promoteOutputToReference(projectId, assetId)
  })

  handle(IPC_CHANNELS.ASSETS_LIST_SUBFOLDERS, (raw) => {
    const { projectId } = parseInput(AssetsProjectInputSchema, raw)
    return assetManager.listSubfolders(projectId)
  })

  handle(IPC_CHANNELS.ASSETS_CREATE_SUBFOLDER, (raw) => {
    const { projectId, subfolder } = parseInput(AssetsCreateSubfolderInputSchema, raw)
    return assetManager.createSubfolder(projectId, subfolder)
  })

  handle(IPC_CHANNELS.ASSETS_REVEAL, (raw) => {
    const { projectId, assetId } = parseInput(AssetsAssetInputSchema, raw)
    return assetManager.revealAsset(projectId, assetId)
  })

  handle(IPC_CHANNELS.ASSETS_DELETE, (raw) => {
    const { projectId, assetId } = parseInput(AssetsAssetInputSchema, raw)
    return assetManager.deleteAsset(projectId, assetId)
  })

  handle(IPC_CHANNELS.ASSETS_RENAME, (raw) => {
    const { projectId, assetId, newName } = parseInput(RenameAssetRequestSchema, raw)
    return assetManager.renameAsset(projectId, assetId, newName)
  })

  handle(IPC_CHANNELS.ASSETS_READ_TEXT, (raw) => {
    const { projectId, assetId } = parseInput(AssetsAssetInputSchema, raw)
    return assetManager.readTextContent(projectId, assetId)
  })

  // -------------------------------------------------------------------------
  // Models
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.MODELS_LIST, () => runOrchestrator.listModels())

  handle(IPC_CHANNELS.MODELS_SYNC, () => runOrchestrator.syncModels())

  handle(IPC_CHANNELS.MODELS_GET_STATUS, () => runOrchestrator.getApiStatus())

  // -------------------------------------------------------------------------
  // Runs & Realtime
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.RUNS_EXECUTE, (raw) => {
    const request = parseInput(RunRequestSchema, raw)
    return runOrchestrator.executeRun(request)
  })

  handle(IPC_CHANNELS.RUNS_CANCEL, (raw) => {
    const { runId } = parseInput(RunsCancelInputSchema, raw)
    return runOrchestrator.cancelRun(runId)
  })

  handle(IPC_CHANNELS.RUNS_LIST, (raw) => {
    const { projectId } = parseInput(RunsListInputSchema, raw)
    return runOrchestrator.listRuns(projectId)
  })

  handle(IPC_CHANNELS.RUNS_GET, (raw) => {
    const { projectId, runId } = parseInput(RunsGetInputSchema, raw)
    const run = runOrchestrator.getRun(projectId, runId)
    if (!run) {
      throw new ProjectManagerError('NOT_FOUND', `Run not found: ${runId}`)
    }
    return run
  })

  handle(IPC_CHANNELS.RUNS_REALTIME_START, (raw) => {
    const request = parseInput(RealtimeStartRequestSchema, raw)
    return runOrchestrator.startRealtime(request)
  })

  handle(IPC_CHANNELS.RUNS_REALTIME_SEND, (raw) => {
    const request = parseInput(RealtimeSendRequestSchema, raw)
    return runOrchestrator.sendRealtime(request)
  })

  handle(IPC_CHANNELS.RUNS_REALTIME_STOP, (raw) => {
    const request = parseInput(RealtimeStopRequestSchema, raw)
    return runOrchestrator.stopRealtime(request)
  })

  // -------------------------------------------------------------------------
  // Usage
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.USAGE_GET_SUMMARY, (raw) => {
    const parsed = parseInput(UsageGetSummaryInputSchema, raw)
    const projectId = parsed?.projectId ?? projectManager.getActiveProject()?.id ?? null
    return usageLedger.getSummary(projectId)
  })

  handle(IPC_CHANNELS.USAGE_LIST_ENTRIES, (raw) => {
    const parsed = parseInput(UsageListEntriesInputSchema, raw)
    return usageLedger.listLedger({
      scope: parsed?.scope,
      projectId: parsed?.projectId ?? projectManager.getActiveProject()?.id ?? null,
      limit: parsed?.limit
    })
  })

  handle(IPC_CHANNELS.USAGE_UPDATE_BUDGET, (raw) => {
    const input = parseInput(UpdateUsageBudgetRequestSchema, raw)
    const projectId = projectManager.getActiveProject()?.id ?? null
    return usageLedger.updateBudget(input, projectId)
  })

  // -------------------------------------------------------------------------
  // Settings
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.SETTINGS_GET, () => settingsStore.get())

  handle(IPC_CHANNELS.SETTINGS_UPDATE, (raw) => {
    const patch = parseInput(AppSettingsPatchSchema, raw)
    return settingsStore.update(patch)
  })

  // -------------------------------------------------------------------------
  // Internal Prompts
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.PROMPTS_LIST, async () => {
    const settings = await settingsStore.get()
    return buildInternalPromptViewModels(settings.customPrompts)
  })

  handle(IPC_CHANNELS.PROMPTS_SET_CUSTOM, async (raw) => {
    const input = parseInput(PromptsSetCustomInputSchema, raw)
    const updated = await settingsStore.setCustomPrompt(input.id, input.content, input.baseVersion)
    return buildInternalPromptViewModels(updated.customPrompts)
  })

  handle(IPC_CHANNELS.PROMPTS_RESET, async (raw) => {
    const input = parseInput(PromptsResetInputSchema, raw)
    const updated = await settingsStore.resetCustomPrompt(input.id)
    return buildInternalPromptViewModels(updated.customPrompts)
  })

  // -------------------------------------------------------------------------
  // Updates
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.UPDATES_GET_STATUS, () => updateManager.getStatus())

  handle(IPC_CHANNELS.UPDATES_CHECK, () => updateManager.checkForUpdates())

  handle(IPC_CHANNELS.UPDATES_DOWNLOAD_AND_INSTALL, () => updateManager.downloadAndInstall())

  const mixedChatStore = new MixedChatStore(projectManager)
  const mixedChatOrchestrator = new MixedChatOrchestrator({
    store: mixedChatStore,
    runOrchestrator,
    assetManager,
    settingsStore
  })

  // -------------------------------------------------------------------------
  // Mixed Spark Chat
  // -------------------------------------------------------------------------
  handle(IPC_CHANNELS.MIXED_CHAT_LIST, (raw) => {
    const { projectId } = parseInput(MixedChatListInputSchema, raw)
    return mixedChatOrchestrator.list(projectId)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_GET, (raw) => {
    const { projectId, chatId } = parseInput(MixedChatGetInputSchema, raw)
    return mixedChatOrchestrator.get(projectId, chatId)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_CREATE, (raw) => {
    const input = parseInput(MixedChatCreateInputSchema, raw)
    return mixedChatOrchestrator.create(input)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_RENAME, (raw) => {
    const { projectId, chatId, title } = parseInput(MixedChatRenameInputSchema, raw)
    return mixedChatOrchestrator.rename(projectId, chatId, title)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_DELETE, (raw) => {
    const { projectId, chatId } = parseInput(MixedChatDeleteInputSchema, raw)
    return mixedChatOrchestrator.delete(projectId, chatId)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_SEND, (raw) => {
    const input = parseInput(MixedChatSendInputSchema, raw)
    return mixedChatOrchestrator.sendMessage(input)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_ANSWER, (raw) => {
    const input = parseInput(MixedChatAnswerInputSchema, raw)
    return mixedChatOrchestrator.answerQuestions(input)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_RETRY_GEN, (raw) => {
    const input = parseInput(MixedChatRetryGenInputSchema, raw)
    return mixedChatOrchestrator.retryGeneration(input)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_CANCEL, (raw) => {
    const { chatId } = parseInput(MixedChatCancelInputSchema, raw)
    return mixedChatOrchestrator.cancelTurn(chatId, true)
  })

  handle(IPC_CHANNELS.MIXED_CHAT_APPEND_VOICE_TURN, (raw) => {
    const input = parseInput(MixedChatAppendVoiceTurnInputSchema, raw)
    return mixedChatOrchestrator.appendVoiceTurn(input)
  })

  // -------------------------------------------------------------------------
  // Push-event forwarding (main -> renderer)
  // -------------------------------------------------------------------------
  const unsubProjects = projectManager.onChanged((event) => {
    sendToRenderer(getWindow, IPC_EVENTS.PROJECTS_CHANGED, event)
  })

  const unsubAssets = assetManager.onUpdated((event) => {
    sendToRenderer(getWindow, IPC_EVENTS.ASSETS_UPDATED, event)
  })

  const unsubRuns = runOrchestrator.onStreamEvent((event) => {
    sendToRenderer(getWindow, IPC_EVENTS.RUNS_STREAM_EVENT, event)
  })

  const unsubUsage = usageLedger.onUpdated((summary) => {
    sendToRenderer(getWindow, IPC_EVENTS.USAGE_UPDATED, summary)
  })

  const unsubUpdates = updateManager.onStatus((status) => {
    sendToRenderer(getWindow, IPC_EVENTS.UPDATES_STATUS, status)
  })

  const unsubMixedChat = mixedChatOrchestrator.onEvent((event) => {
    sendToRenderer(getWindow, IPC_EVENTS.MIXED_CHAT_EVENT, event)
  })

  return () => {
    unsubProjects()
    unsubAssets()
    unsubRuns()
    unsubUsage()
    unsubUpdates()
    unsubMixedChat()
    for (const channel of registeredChannels) {
      ipcMain.removeHandler(channel)
    }
  }
}
