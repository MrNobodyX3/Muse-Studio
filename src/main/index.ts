import { app, BrowserWindow, session, shell } from 'electron'
import { join, resolve } from 'path'
import { fileURLToPath } from 'url'
import { registerIpc } from './ipc/registerIpc'
import {
  ASSET_PROTOCOL_SCHEME,
  registerAssetProtocolHandler,
  registerAssetSchemePrivileges
} from './protocol/assetProtocol'
import { RunOrchestrator } from './runs/runOrchestrator'
import { SecretVault } from './security/secretVault'
import { SettingsStore } from './storage/settingsStore'
import { UsageLedger } from './storage/usageLedger'
import { UpdateManager } from './updates/updateManager'
import { AssetManager } from './workspace/assetManager'
import { ProjectManager } from './workspace/projectManager'

// Must run before app.whenReady()
app.setName('MuseStudio')
registerAssetSchemePrivileges()

let mainWindow: BrowserWindow | null = null
let disposeIpc: (() => void) | null = null
let orchestratorRef: RunOrchestrator | null = null
let updateManagerRef: UpdateManager | null = null

function getRendererDevUrl(): string | undefined {
  return process.env.ELECTRON_RENDERER_URL || undefined
}

function buildCspHeader(devUrl?: string): string {
  const isDev = Boolean(devUrl)
  let devOrigin = ''
  let devWsOrigin = ''
  if (devUrl) {
    try {
      const parsed = new URL(devUrl)
      devOrigin = ` ${parsed.origin}`
      devWsOrigin = ` ${parsed.protocol === 'https:' ? 'wss:' : 'ws:'}//${parsed.host}`
    } catch {
      devOrigin = ''
      devWsOrigin = ''
    }
  }

  const directives = [
    `default-src 'self'${devOrigin}`,
    isDev
      ? `script-src 'self' 'unsafe-inline' 'unsafe-eval'${devOrigin}`
      : `script-src 'self'`,
    `style-src 'self' 'unsafe-inline'${devOrigin}`,
    `img-src 'self' data: blob: ${ASSET_PROTOCOL_SCHEME}:${devOrigin}`,
    `media-src 'self' data: blob: ${ASSET_PROTOCOL_SCHEME}:${devOrigin}`,
    `font-src 'self' data:${devOrigin}`,
    `connect-src 'self' ${ASSET_PROTOCOL_SCHEME}:${devOrigin}${devWsOrigin}`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `frame-ancestors 'none'`
  ]

  return directives.join('; ')
}

function installCspHeaders(devUrl?: string): void {
  const csp = buildCspHeader(devUrl)
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    const headers = { ...(details.responseHeaders ?? {}) }
    headers['Content-Security-Policy'] = [csp]
    callback({ responseHeaders: headers })
  })
}

function isAllowedNavigation(targetUrl: string, devUrl?: string): boolean {
  let parsed: URL
  try {
    parsed = new URL(targetUrl)
  } catch {
    return false
  }

  if (parsed.protocol === 'file:') {
    try {
      const targetPath = resolve(fileURLToPath(parsed))
      const allowedIndexPath = resolve(join(__dirname, '../renderer/index.html'))
      return process.platform === 'win32'
        ? targetPath.toLowerCase() === allowedIndexPath.toLowerCase()
        : targetPath === allowedIndexPath
    } catch {
      return false
    }
  }

  if (devUrl) {
    try {
      return parsed.origin === new URL(devUrl).origin
    } catch {
      return false
    }
  }

  return false
}

function openExternalIfHttps(targetUrl: string): void {
  try {
    const parsed = new URL(targetUrl)
    if (parsed.protocol === 'https:') {
      void shell.openExternal(parsed.toString())
    }
  } catch {
    // Ignore malformed URLs
  }
}

function createMainWindow(): BrowserWindow {
  const devUrl = getRendererDevUrl()

  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#0B0E14',
    title: 'Muse Studio',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  })

  // Block unexpected popups/new windows; allow only explicit https: external links
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfHttps(url)
    return { action: 'deny' }
  })

  // Block unexpected in-window navigation
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, devUrl)) {
      event.preventDefault()
      openExternalIfHttps(url)
    }
  })

  win.once('ready-to-show', () => {
    win.show()
  })

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null
    }
  })

  if (devUrl) {
    void win.loadURL(devUrl)
  } else {
    void win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

async function bootstrap(): Promise<void> {
  const devUrl = getRendererDevUrl()
  installCspHeaders(devUrl)

  const settingsStore = new SettingsStore()
  const secretVault = new SecretVault()
  const projectManager = new ProjectManager(settingsStore)
  const assetManager = new AssetManager(projectManager)
  const usageLedger = new UsageLedger({
    resolveProjectRoot: (projectId) => projectManager.getProjectRoot(projectId)
  })
  const runOrchestrator = new RunOrchestrator({
    secretVault,
    projectManager,
    assetManager,
    usageLedger,
    settingsStore
  })
  orchestratorRef = runOrchestrator

  const updateManager = new UpdateManager()
  updateManagerRef = updateManager

  registerAssetProtocolHandler(assetManager)
  await projectManager.init()

  disposeIpc = registerIpc({
    getWindow: () => mainWindow,
    secretVault,
    settingsStore,
    projectManager,
    assetManager,
    usageLedger,
    runOrchestrator,
    updateManager
  })

  mainWindow = createMainWindow()
  mainWindow.webContents.once('did-finish-load', () => {
    updateManager.startAutoCheck()
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow()
    }
  })
}

const gotSingleInstanceLock = app.requestSingleInstanceLock()
if (!gotSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app
    .whenReady()
    .then(bootstrap)
    .catch((error) => {
      console.error('Failed to bootstrap Muse Studio:', error)
      app.quit()
    })
}

app.on('before-quit', () => {
  orchestratorRef?.cancelAll()
  updateManagerRef?.dispose()
  updateManagerRef = null
  disposeIpc?.()
  disposeIpc = null
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
