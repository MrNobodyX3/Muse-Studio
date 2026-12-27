import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import {
  IPC_CHANNELS,
  IPC_EVENTS,
  type MuseApi,
  type UnsubscribeFn
} from '@shared/ipcChannels'

function subscribe<T>(channel: string, listener: (payload: T) => void): UnsubscribeFn {
  const handler = (_event: IpcRendererEvent, payload: T): void => {
    listener(payload)
  }
  ipcRenderer.on(channel, handler)
  return () => {
    ipcRenderer.removeListener(channel, handler)
  }
}

/**
 * Sandboxed preload bridge exposed at `window.muse`.
 * Security invariants:
 * - Never exposes raw `ipcRenderer`.
 * - Only exposes explicitly enumerated IPC channels.
 * - Never returns raw API key, prefix, suffix, mask, or length.
 */
const api: MuseApi = {
  auth: {
    getKeyStatus: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_GET_KEY_STATUS),
    replaceKey: (apiKey) => ipcRenderer.invoke(IPC_CHANNELS.AUTH_REPLACE_KEY, { apiKey }),
    clearKey: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_CLEAR_KEY),
    testConnection: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_TEST_CONNECTION)
  },
  projects: {
    getWorkspace: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_GET_WORKSPACE),
    selectWorkspaceFolder: () =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_SELECT_WORKSPACE_FOLDER),
    setWorkspaceFolder: (rootPath) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_SET_WORKSPACE_FOLDER, { rootPath }),
    createInWorkspace: (name) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_CREATE_IN_WORKSPACE, { name }),
    revealWorkspaceFolder: () =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_REVEAL_WORKSPACE_FOLDER),
    listRecent: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_LIST_RECENT),
    openDialog: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_OPEN_DIALOG),
    open: (rootPath) => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_OPEN, { rootPath }),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_CREATE, input),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_CLOSE),
    revealFolder: (projectId) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.PROJECTS_REVEAL_FOLDER,
        projectId !== undefined ? { projectId } : undefined
      ),
    removeRecent: (projectId) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROJECTS_REMOVE_RECENT, { projectId }),
    onChanged: (listener) => subscribe(IPC_EVENTS.PROJECTS_CHANGED, listener)
  },
  assets: {
    list: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_LIST, input),
    importDialog: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_IMPORT_DIALOG, input),
    importPaths: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_IMPORT_PATHS, input),
    addTextReference: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_ADD_TEXT_REFERENCE, input),
    promoteOutputToReference: (input) =>
      ipcRenderer.invoke(IPC_CHANNELS.ASSETS_PROMOTE_OUTPUT_TO_REFERENCE, input),
    listSubfolders: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_LIST_SUBFOLDERS, input),
    createSubfolder: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_CREATE_SUBFOLDER, input),
    reveal: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_REVEAL, input),
    delete: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_DELETE, input),
    renameAsset: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_RENAME, input),
    readText: (input) => ipcRenderer.invoke(IPC_CHANNELS.ASSETS_READ_TEXT, input),
    getPathForFile: (file) => webUtils.getPathForFile(file),
    onUpdated: (listener) => subscribe(IPC_EVENTS.ASSETS_UPDATED, listener)
  },
  models: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.MODELS_LIST),
    sync: () => ipcRenderer.invoke(IPC_CHANNELS.MODELS_SYNC),
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.MODELS_GET_STATUS)
  },
  runs: {
    execute: (request) => ipcRenderer.invoke(IPC_CHANNELS.RUNS_EXECUTE, request),
    cancel: (input) => ipcRenderer.invoke(IPC_CHANNELS.RUNS_CANCEL, input),
    list: (input) => ipcRenderer.invoke(IPC_CHANNELS.RUNS_LIST, input),
    get: (input) => ipcRenderer.invoke(IPC_CHANNELS.RUNS_GET, input),
    realtimeStart: (request) => ipcRenderer.invoke(IPC_CHANNELS.RUNS_REALTIME_START, request),
    realtimeSend: (request) => ipcRenderer.invoke(IPC_CHANNELS.RUNS_REALTIME_SEND, request),
    realtimeStop: (request) => ipcRenderer.invoke(IPC_CHANNELS.RUNS_REALTIME_STOP, request),
    onStreamEvent: (listener) => subscribe(IPC_EVENTS.RUNS_STREAM_EVENT, listener)
  },
  usage: {
    getSummary: (input) => ipcRenderer.invoke(IPC_CHANNELS.USAGE_GET_SUMMARY, input),
    listEntries: (input) => ipcRenderer.invoke(IPC_CHANNELS.USAGE_LIST_ENTRIES, input),
    updateBudget: (input) => ipcRenderer.invoke(IPC_CHANNELS.USAGE_UPDATE_BUDGET, input),
    onUpdated: (listener) => subscribe(IPC_EVENTS.USAGE_UPDATED, listener)
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch)
  },
  prompts: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.PROMPTS_LIST),
    setCustom: (input) => ipcRenderer.invoke(IPC_CHANNELS.PROMPTS_SET_CUSTOM, input),
    reset: (input) => ipcRenderer.invoke(IPC_CHANNELS.PROMPTS_RESET, input)
  },
  updates: {
    getStatus: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATES_GET_STATUS),
    check: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATES_CHECK),
    downloadAndInstall: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATES_DOWNLOAD_AND_INSTALL),
    onStatus: (listener) => subscribe(IPC_EVENTS.UPDATES_STATUS, listener)
  },
  mixedChat: {
    list: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_LIST, input),
    get: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_GET, input),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_CREATE, input),
    rename: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_RENAME, input),
    delete: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_DELETE, input),
    send: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_SEND, input),
    answer: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_ANSWER, input),
    retryGeneration: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_RETRY_GEN, input),
    cancel: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_CANCEL, input),
    appendVoiceTurn: (input) => ipcRenderer.invoke(IPC_CHANNELS.MIXED_CHAT_APPEND_VOICE_TURN, input),
    onEvent: (listener) => subscribe(IPC_EVENTS.MIXED_CHAT_EVENT, listener)
  }
}

contextBridge.exposeInMainWorld('muse', api)
