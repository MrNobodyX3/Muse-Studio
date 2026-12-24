import { execFile, spawn } from 'child_process'
import { EventEmitter } from 'events'
import { createWriteStream, existsSync } from 'fs'
import { mkdir, unlink } from 'fs/promises'
import os from 'os'
import { basename, join } from 'path'
import { app, shell } from 'electron'
import type { UpdateMode, UpdateStatus } from '@shared/types'

export const DEFAULT_GITHUB_OWNER = 'MrNobodyX3'
export const DEFAULT_GITHUB_REPO = 'Muse-Studio'
export const DEFAULT_AUTO_CHECK_DELAY_MS = 4_000
export const DEFAULT_AUTO_CHECK_INTERVAL_MS = 4 * 60 * 60 * 1_000

export interface GitHubReleaseAsset {
  name: string
  browser_download_url: string
  size?: number
}

interface GitHubReleaseResponse {
  tag_name?: string
  name?: string | null
  body?: string | null
  html_url?: string
  published_at?: string | null
  assets?: GitHubReleaseAsset[]
}

export interface ExecResult {
  stdout: string
  stderr: string
}

export interface UpdateManagerOptions {
  currentVersion?: string
  isPackaged?: boolean
  appRoot?: string
  repoOwner?: string
  repoName?: string
  fetchFn?: typeof fetch
  openExternalFn?: (url: string) => Promise<void>
  relaunchFn?: () => void
  exitFn?: (code: number) => void
  quitFn?: () => void
  spawnFn?: typeof spawn
  execFn?: (file: string, args: string[], options: { cwd: string }) => Promise<ExecResult>
  autoCheckDelayMs?: number
  autoCheckIntervalMs?: number
  tempDir?: string
}

interface ParsedSemver {
  major: number
  minor: number
  patch: number
  prerelease: string[]
}

/**
 * Normalizes a version string by trimming whitespace and removing a leading `v`/`V`.
 */
export function normalizeVersion(version: string): string {
  return version.trim().replace(/^[vV]+/, '')
}

function parseSemver(version: string): ParsedSemver | null {
  const normalized = normalizeVersion(version).split('+')[0] ?? ''
  const match = normalized.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/)
  if (!match) return null

  return {
    major: Number.parseInt(match[1], 10),
    minor: match[2] ? Number.parseInt(match[2], 10) : 0,
    patch: match[3] ? Number.parseInt(match[3], 10) : 0,
    prerelease: match[4] ? match[4].split('.').filter(Boolean) : []
  }
}

function comparePrerelease(a: string[], b: string[]): number {
  if (a.length === 0 && b.length === 0) return 0
  if (a.length === 0) return 1
  if (b.length === 0) return -1

  const len = Math.max(a.length, b.length)
  for (let i = 0; i < len; i += 1) {
    const partA = a[i]
    const partB = b[i]
    if (partA === undefined) return -1
    if (partB === undefined) return 1
    if (partA === partB) continue

    const aIsNum = /^\d+$/.test(partA)
    const bIsNum = /^\d+$/.test(partB)
    if (aIsNum && bIsNum) {
      const diff = Number.parseInt(partA, 10) - Number.parseInt(partB, 10)
      if (diff !== 0) return diff > 0 ? 1 : -1
    } else if (aIsNum) {
      return -1
    } else if (bIsNum) {
      return 1
    } else {
      return partA < partB ? -1 : 1
    }
  }

  return 0
}

/**
 * Compares two semantic version strings (with optional leading `v`).
 * Returns `-1` if `a < b`, `0` if `a == b`, and `1` if `a > b`.
 */
export function compareSemver(a: string, b: string): number {
  const parsedA = parseSemver(a)
  const parsedB = parseSemver(b)

  if (!parsedA || !parsedB) {
    const normA = normalizeVersion(a)
    const normB = normalizeVersion(b)
    if (normA === normB) return 0
    return normA < normB ? -1 : 1
  }

  if (parsedA.major !== parsedB.major) return parsedA.major > parsedB.major ? 1 : -1
  if (parsedA.minor !== parsedB.minor) return parsedA.minor > parsedB.minor ? 1 : -1
  if (parsedA.patch !== parsedB.patch) return parsedA.patch > parsedB.patch ? 1 : -1

  return comparePrerelease(parsedA.prerelease, parsedB.prerelease)
}

/**
 * Selects the best Windows executable asset from a GitHub release.
 * Prefers `*Setup*.exe`, then `*portable*.exe`, then any `.exe`.
 */
export function selectWindowsReleaseAsset(assets: GitHubReleaseAsset[]): GitHubReleaseAsset | null {
  if (!Array.isArray(assets) || assets.length === 0) return null

  const exeAssets = assets.filter(
    (asset) =>
      typeof asset?.name === 'string' &&
      asset.name.toLowerCase().endsWith('.exe') &&
      typeof asset.browser_download_url === 'string' &&
      asset.browser_download_url.length > 0
  )
  if (exeAssets.length === 0) return null

  const setup = exeAssets.find((asset) => asset.name.toLowerCase().includes('setup'))
  if (setup) return setup

  const portable = exeAssets.find((asset) => asset.name.toLowerCase().includes('portable'))
  if (portable) return portable

  return exeAssets[0]
}

/**
 * Validates that a release download URL is strictly HTTPS on GitHub domains.
 */
export function isAllowedGitHubDownloadUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }

  if (parsed.protocol !== 'https:') return false
  const hostname = parsed.hostname.toLowerCase()
  return hostname === 'github.com' || hostname.endsWith('.githubusercontent.com')
}

function sanitizeAssetFilename(name: string): string {
  const base = basename(name || 'MuseStudio-Setup.exe')
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_')
  if (!cleaned || cleaned === '.' || cleaned === '..') {
    return 'MuseStudio-Setup.exe'
  }
  return cleaned
}

function defaultExec(file: string, args: string[], options: { cwd: string }): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(file)
    execFile(
      file,
      args,
      { cwd: options.cwd, shell: useShell, windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const errMsg = stderr?.trim() || stdout?.trim() || error.message
          reject(new Error(errMsg))
          return
        }
        resolve({ stdout: stdout ?? '', stderr: stderr ?? '' })
      }
    )
  })
}

export class UpdateManager {
  private readonly emitter = new EventEmitter()
  private readonly currentVersion: string
  private readonly isPackaged: boolean
  private readonly appRoot: string
  private readonly repoOwner: string
  private readonly repoName: string
  private readonly fetchFn: typeof fetch
  private readonly openExternalFn: (url: string) => Promise<void>
  private readonly relaunchFn: () => void
  private readonly exitFn: (code: number) => void
  private readonly quitFn: () => void
  private readonly spawnFn: typeof spawn
  private readonly execFn: (file: string, args: string[], options: { cwd: string }) => Promise<ExecResult>
  private readonly autoCheckDelayMs: number
  private readonly autoCheckIntervalMs: number
  private readonly tempDir: string

  private status: UpdateStatus
  private delayTimer: NodeJS.Timeout | null = null
  private intervalTimer: NodeJS.Timeout | null = null
  private activeCheckPromise: Promise<UpdateStatus> | null = null
  private activeInstallPromise: Promise<UpdateStatus> | null = null
  private disposed = false

  constructor(options: UpdateManagerOptions = {}) {
    this.currentVersion = normalizeVersion(options.currentVersion ?? app?.getVersion() ?? '0.0.0')
    this.isPackaged = options.isPackaged ?? app?.isPackaged ?? false
    this.appRoot = options.appRoot ?? app?.getAppPath() ?? process.cwd()
    this.repoOwner = options.repoOwner ?? DEFAULT_GITHUB_OWNER
    this.repoName = options.repoName ?? DEFAULT_GITHUB_REPO
    this.fetchFn = options.fetchFn ?? fetch
    this.openExternalFn = options.openExternalFn ?? ((url) => shell.openExternal(url))
    this.relaunchFn = options.relaunchFn ?? (() => app.relaunch())
    this.exitFn = options.exitFn ?? ((code) => app.exit(code))
    this.quitFn = options.quitFn ?? (() => app.quit())
    this.spawnFn = options.spawnFn ?? spawn
    this.execFn = options.execFn ?? defaultExec
    this.autoCheckDelayMs = options.autoCheckDelayMs ?? DEFAULT_AUTO_CHECK_DELAY_MS
    this.autoCheckIntervalMs = options.autoCheckIntervalMs ?? DEFAULT_AUTO_CHECK_INTERVAL_MS
    this.tempDir = options.tempDir ?? join(os.tmpdir(), 'muse-studio-updates')

    this.status = {
      state: 'idle',
      currentVersion: this.currentVersion,
      latestVersion: null,
      releaseName: null,
      releaseNotes: null,
      releaseUrl: null,
      publishedAt: null,
      downloadUrl: null,
      assetName: null,
      assetSize: null,
      progressPercent: null,
      statusMessage: null,
      error: null,
      updateMode: this.determineUpdateMode(null),
      checkedAt: null
    }
  }

  getStatus(): UpdateStatus {
    return { ...this.status }
  }

  onStatus(listener: (status: UpdateStatus) => void): () => void {
    this.emitter.on('status', listener)
    return () => {
      this.emitter.removeListener('status', listener)
    }
  }

  startAutoCheck(): void {
    if (this.disposed || this.delayTimer || this.intervalTimer) return

    this.delayTimer = setTimeout(() => {
      this.delayTimer = null
      if (!this.disposed) {
        void this.checkForUpdates()
      }
    }, this.autoCheckDelayMs)
    this.delayTimer.unref?.()

    this.intervalTimer = setInterval(() => {
      if (!this.disposed) {
        void this.checkForUpdates()
      }
    }, this.autoCheckIntervalMs)
    this.intervalTimer.unref?.()
  }

  dispose(): void {
    this.disposed = true
    if (this.delayTimer) {
      clearTimeout(this.delayTimer)
      this.delayTimer = null
    }
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer)
      this.intervalTimer = null
    }
    this.emitter.removeAllListeners()
  }

  private determineUpdateMode(asset: GitHubReleaseAsset | null): UpdateMode {
    if (!this.isPackaged && existsSync(join(this.appRoot, '.git'))) {
      return 'git'
    }
    if (asset) {
      return 'installer'
    }
    return 'external'
  }

  private emitStatus(patch: Partial<UpdateStatus>): UpdateStatus {
    this.status = {
      ...this.status,
      ...patch
    }
    const snapshot = this.getStatus()
    this.emitter.emit('status', snapshot)
    return snapshot
  }

  async checkForUpdates(): Promise<UpdateStatus> {
    if (this.activeInstallPromise) {
      return this.getStatus()
    }
    if (this.activeCheckPromise) {
      return this.activeCheckPromise
    }

    this.activeCheckPromise = this.performCheck().finally(() => {
      this.activeCheckPromise = null
    })
    return this.activeCheckPromise
  }

  private async performCheck(): Promise<UpdateStatus> {
    this.emitStatus({
      state: 'checking',
      statusMessage: 'Checking for updates...',
      error: null,
      progressPercent: null
    })

    const apiUrl = `https://api.github.com/repos/${this.repoOwner}/${this.repoName}/releases/latest`
    const checkedAt = new Date().toISOString()

    try {
      // Intentionally unauthenticated public GitHub API request (never sends Meta API key).
      const response = await this.fetchFn(apiUrl, {
        method: 'GET',
        headers: {
          'User-Agent': `MuseStudio/${this.currentVersion}`,
          Accept: 'application/vnd.github+json'
        }
      })

      if (response.status === 404) {
        return this.emitStatus({
          state: 'up_to_date',
          latestVersion: this.currentVersion,
          releaseName: null,
          releaseNotes: null,
          releaseUrl: null,
          publishedAt: null,
          downloadUrl: null,
          assetName: null,
          assetSize: null,
          progressPercent: null,
          statusMessage: 'No releases published yet.',
          error: null,
          updateMode: this.determineUpdateMode(null),
          checkedAt
        })
      }

      if (!response.ok) {
        return this.emitStatus({
          state: 'error',
          statusMessage: null,
          error: `GitHub API returned HTTP ${response.status}.`,
          checkedAt
        })
      }

      const release = (await response.json()) as GitHubReleaseResponse
      const rawTag = release.tag_name ?? ''
      const latestVersion = normalizeVersion(rawTag)
      if (!latestVersion) {
        return this.emitStatus({
          state: 'error',
          statusMessage: null,
          error: 'Latest GitHub release is missing a version tag.',
          checkedAt
        })
      }

      const asset = selectWindowsReleaseAsset(release.assets ?? [])
      const updateMode = this.determineUpdateMode(asset)
      const isNewer = compareSemver(latestVersion, this.currentVersion) > 0

      if (isNewer) {
        return this.emitStatus({
          state: 'available',
          latestVersion,
          releaseName: release.name ?? rawTag,
          releaseNotes: release.body ?? null,
          releaseUrl: release.html_url ?? null,
          publishedAt: release.published_at ?? null,
          downloadUrl: asset?.browser_download_url ?? null,
          assetName: asset?.name ?? null,
          assetSize: typeof asset?.size === 'number' && asset.size >= 0 ? asset.size : null,
          progressPercent: null,
          statusMessage: `Version ${latestVersion} is available.`,
          error: null,
          updateMode,
          checkedAt
        })
      }

      return this.emitStatus({
        state: 'up_to_date',
        latestVersion,
        releaseName: release.name ?? rawTag,
        releaseNotes: release.body ?? null,
        releaseUrl: release.html_url ?? null,
        publishedAt: release.published_at ?? null,
        downloadUrl: asset?.browser_download_url ?? null,
        assetName: asset?.name ?? null,
        assetSize: typeof asset?.size === 'number' && asset.size >= 0 ? asset.size : null,
        progressPercent: null,
        statusMessage: `You are up to date (v${this.currentVersion}).`,
        error: null,
        updateMode,
        checkedAt
      })
    } catch (error) {
      return this.emitStatus({
        state: 'error',
        statusMessage: null,
        error: error instanceof Error ? error.message : 'Failed to check for updates.',
        checkedAt
      })
    }
  }

  async downloadAndInstall(): Promise<UpdateStatus> {
    if (this.activeInstallPromise) {
      return this.activeInstallPromise
    }

    if (this.status.state !== 'available') {
      const checked = await this.checkForUpdates()
      if (checked.state !== 'available') {
        return checked
      }
    }

    this.activeInstallPromise = this.performDownloadAndInstall().finally(() => {
      this.activeInstallPromise = null
    })
    return this.activeInstallPromise
  }

  private async performDownloadAndInstall(): Promise<UpdateStatus> {
    const mode = this.status.updateMode

    if (mode === 'git') {
      return this.performGitUpdate()
    }
    if (mode === 'installer') {
      return this.performInstallerUpdate()
    }
    return this.performExternalUpdate()
  }

  private async performGitUpdate(): Promise<UpdateStatus> {
    try {
      const statusResult = await this.execFn(
        'git',
        ['status', '--porcelain', '--untracked-files=no'],
        { cwd: this.appRoot }
      )
      if (statusResult.stdout.trim().length > 0) {
        return this.emitStatus({
          state: 'error',
          progressPercent: null,
          statusMessage: null,
          error:
            'Local tracked files have uncommitted changes. Commit or stash your changes before updating.'
        })
      }

      const oldHead = (
        await this.execFn('git', ['rev-parse', 'HEAD'], { cwd: this.appRoot })
      ).stdout.trim()

      this.emitStatus({
        state: 'downloading',
        progressPercent: 15,
        statusMessage: 'Downloading latest changes from GitHub...',
        error: null
      })

      await this.execFn('git', ['fetch', '--tags', 'origin'], { cwd: this.appRoot })
      await this.execFn('git', ['pull', '--ff-only', 'origin', 'main'], { cwd: this.appRoot })

      const diffResult = await this.execFn(
        'git',
        ['diff', '--name-only', oldHead, 'HEAD', '--', 'package-lock.json'],
        { cwd: this.appRoot }
      )

      const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm'
      if (diffResult.stdout.trim().length > 0) {
        this.emitStatus({
          state: 'downloading',
          progressPercent: 50,
          statusMessage: 'Installing updated dependencies...',
          error: null
        })
        await this.execFn(npmCmd, ['install'], { cwd: this.appRoot })
      }

      this.emitStatus({
        state: 'downloading',
        progressPercent: 75,
        statusMessage: 'Rebuilding Muse Studio...',
        error: null
      })
      await this.execFn(npmCmd, ['run', 'build'], { cwd: this.appRoot })

      const updatedStatus = this.emitStatus({
        state: 'installing',
        progressPercent: 100,
        statusMessage: 'Restarting Muse Studio...',
        error: null
      })

      this.relaunchFn()
      this.exitFn(0)
      return updatedStatus
    } catch (error) {
      return this.emitStatus({
        state: 'error',
        progressPercent: null,
        statusMessage: null,
        error: error instanceof Error ? error.message : 'Git update failed.'
      })
    }
  }

  private async performInstallerUpdate(): Promise<UpdateStatus> {
    const downloadUrl = this.status.downloadUrl
    if (!downloadUrl || !isAllowedGitHubDownloadUrl(downloadUrl)) {
      return this.emitStatus({
        state: 'error',
        progressPercent: null,
        statusMessage: null,
        error: 'Update download URL is missing or not an allowed GitHub HTTPS URL.'
      })
    }

    const filename = sanitizeAssetFilename(this.status.assetName ?? 'MuseStudio-Setup.exe')
    const destPath = join(this.tempDir, filename)

    try {
      await mkdir(this.tempDir, { recursive: true })
      this.emitStatus({
        state: 'downloading',
        progressPercent: 0,
        statusMessage: 'Downloading update installer...',
        error: null
      })

      const response = await this.fetchFn(downloadUrl, {
        method: 'GET',
        headers: {
          'User-Agent': `MuseStudio/${this.currentVersion}`
        }
      })

      if (!response.ok || !response.body) {
        return this.emitStatus({
          state: 'error',
          progressPercent: null,
          statusMessage: null,
          error: `Failed to download installer (HTTP ${response.status}).`
        })
      }

      if (response.url && !isAllowedGitHubDownloadUrl(response.url)) {
        return this.emitStatus({
          state: 'error',
          progressPercent: null,
          statusMessage: null,
          error: 'Update download redirected to a non-GitHub URL.'
        })
      }

      const contentLengthHeader = response.headers.get('content-length')
      const headerSize = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : NaN
      const expectedTotal =
        this.status.assetSize !== null && this.status.assetSize > 0
          ? this.status.assetSize
          : Number.isFinite(headerSize) && headerSize > 0
            ? headerSize
            : null

      const writer = createWriteStream(destPath)
      const reader = response.body.getReader()
      let receivedBytes = 0
      let lastPercent = 0

      try {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          if (!value || value.byteLength === 0) continue

          const canContinue = writer.write(Buffer.from(value))
          if (!canContinue) {
            await new Promise<void>((resolve) => writer.once('drain', resolve))
          }

          receivedBytes += value.byteLength
          if (expectedTotal && expectedTotal > 0) {
            const percent = Math.min(100, Math.round((receivedBytes / expectedTotal) * 100))
            if (percent !== lastPercent) {
              lastPercent = percent
              this.emitStatus({
                state: 'downloading',
                progressPercent: percent,
                statusMessage: `Downloading update (${percent}%)...`,
                error: null
              })
            }
          }
        }

        await new Promise<void>((resolve, reject) => {
          writer.end((err?: Error | null) => {
            if (err) reject(err)
            else resolve()
          })
        })
      } catch (streamError) {
        writer.destroy()
        await unlink(destPath).catch(() => undefined)
        throw streamError
      }

      if (this.status.assetSize !== null && this.status.assetSize > 0 && receivedBytes !== this.status.assetSize) {
        await unlink(destPath).catch(() => undefined)
        return this.emitStatus({
          state: 'error',
          progressPercent: null,
          statusMessage: null,
          error: `Downloaded file size mismatch (expected ${this.status.assetSize} bytes, got ${receivedBytes}).`
        })
      }

      const installingStatus = this.emitStatus({
        state: 'installing',
        progressPercent: 100,
        statusMessage: 'Launching installer...',
        error: null
      })

      const child = this.spawnFn(destPath, [], {
        detached: true,
        stdio: 'ignore'
      })
      child.unref()

      this.quitFn()
      return installingStatus
    } catch (error) {
      await unlink(destPath).catch(() => undefined)
      return this.emitStatus({
        state: 'error',
        progressPercent: null,
        statusMessage: null,
        error: error instanceof Error ? error.message : 'Failed to download or launch installer.'
      })
    }
  }

  private async performExternalUpdate(): Promise<UpdateStatus> {
    const releaseUrl = this.status.releaseUrl
    if (!releaseUrl) {
      return this.emitStatus({
        state: 'error',
        progressPercent: null,
        statusMessage: null,
        error: 'Release URL is unavailable.'
      })
    }

    try {
      const parsed = new URL(releaseUrl)
      if (parsed.protocol !== 'https:') {
        throw new Error('Release URL must use HTTPS.')
      }
      await this.openExternalFn(parsed.toString())
      return this.emitStatus({
        state: 'available',
        progressPercent: null,
        statusMessage: 'Opened release page in browser.',
        error: null
      })
    } catch (error) {
      return this.emitStatus({
        state: 'error',
        progressPercent: null,
        statusMessage: null,
        error: error instanceof Error ? error.message : 'Failed to open release page.'
      })
    }
  }
}
