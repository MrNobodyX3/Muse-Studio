import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { randomUUID } from 'crypto'
import path from 'path'
import type { ApiKeyStatus, IpcErrorCode } from '../../shared/types'
import { redactError } from './redact'
import { withFileLock } from '../storage/atomicJson'

const MIN_KEY_LENGTH = 8
const MAX_KEY_LENGTH = 4096
const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/

export class SecretVaultError extends Error {
  readonly code: IpcErrorCode

  constructor(code: IpcErrorCode, message: string) {
    super(message)
    this.name = 'SecretVaultError'
    this.code = code
  }
}

export interface SafeStorageAdapter {
  isEncryptionAvailable(): boolean
  encryptString(plainText: string): Buffer
  decryptString(encrypted: Buffer): string
}

export interface SecretVaultOptions {
  userDataPath?: string
  storage?: SafeStorageAdapter
}

interface SecretMetadata {
  updatedAt: string
}

function isErrnoWithCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === code
  )
}

async function writeFileAtomic(filePath: string, data: Buffer | string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  try {
    await writeFile(tmpPath, data)
    for (let attempt = 0; ; attempt++) {
      try {
        await rename(tmpPath, filePath)
        return
      } catch (err) {
        const isTransient =
          isErrnoWithCode(err, 'EPERM') ||
          isErrnoWithCode(err, 'EBUSY') ||
          isErrnoWithCode(err, 'EACCES')
        if (!isTransient || attempt >= 5) {
          throw err
        }
        await new Promise((resolve) => setTimeout(resolve, 15 * Math.pow(2, attempt)))
      }
    }
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    throw err
  }
}

/**
 * Write-only DPAPI-backed secret vault for the Meta Model API key.
 *
 * Security invariants:
 * - Stored at `<userData>/secrets/meta-api-key.bin` (outside all project folders).
 * - Never falls back to plaintext if OS encryption is unavailable.
 * - Never returns raw key, prefix, suffix, mask, or length in any status/log/error.
 */
export class SecretVault {
  private readonly userDataPathOverride?: string
  private readonly storageOverride?: SafeStorageAdapter
  private cachedUserDataPath?: string
  private cachedStorage?: SafeStorageAdapter

  constructor(options: SecretVaultOptions = {}) {
    this.userDataPathOverride = options.userDataPath
    this.storageOverride = options.storage
  }

  private async resolveUserDataPath(): Promise<string> {
    if (this.userDataPathOverride) return this.userDataPathOverride
    if (this.cachedUserDataPath) return this.cachedUserDataPath
    const electron = await import('electron')
    this.cachedUserDataPath = electron.app.getPath('userData')
    return this.cachedUserDataPath
  }

  private async resolveStorage(): Promise<SafeStorageAdapter> {
    if (this.storageOverride) return this.storageOverride
    if (this.cachedStorage) return this.cachedStorage
    const electron = await import('electron')
    this.cachedStorage = electron.safeStorage
    return this.cachedStorage
  }

  private async getPaths(): Promise<{ keyPath: string; metaPath: string }> {
    const userData = await this.resolveUserDataPath()
    const secretsDir = path.join(userData, 'secrets')
    return {
      keyPath: path.join(secretsDir, 'meta-api-key.bin'),
      metaPath: path.join(secretsDir, 'meta-api-key.meta.json')
    }
  }

  private async readUpdatedAt(metaPath: string): Promise<string | null> {
    try {
      const raw = await readFile(metaPath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<SecretMetadata>
      return typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null
    } catch {
      return null
    }
  }

  /**
   * Returns strictly non-sensitive API key status.
   */
  async getStatus(): Promise<ApiKeyStatus> {
    const storage = await this.resolveStorage()
    const { keyPath, metaPath } = await this.getPaths()

    if (!storage.isEncryptionAvailable()) {
      return {
        configured: false,
        state: 'unavailable',
        updatedAt: null,
        encryptionBackend: 'none',
        message: 'Windows DPAPI encryption is unavailable in this environment.'
      }
    }

    let encrypted: Buffer
    try {
      encrypted = await readFile(keyPath)
    } catch (err) {
      if (isErrnoWithCode(err, 'ENOENT')) {
        return {
          configured: false,
          state: 'missing',
          updatedAt: null,
          encryptionBackend: 'dpapi'
        }
      }
      return {
        configured: false,
        state: 'corrupted',
        updatedAt: null,
        encryptionBackend: 'dpapi',
        message: `Unable to read encrypted key file: ${redactError(err)}`
      }
    }

    if (encrypted.length === 0) {
      return {
        configured: false,
        state: 'corrupted',
        updatedAt: await this.readUpdatedAt(metaPath),
        encryptionBackend: 'dpapi',
        message: 'Encrypted key file is empty. Please replace the API key.'
      }
    }

    try {
      const decrypted = storage.decryptString(encrypted)
      if (!decrypted || decrypted.trim().length === 0) {
        return {
          configured: false,
          state: 'corrupted',
          updatedAt: await this.readUpdatedAt(metaPath),
          encryptionBackend: 'dpapi',
          message: 'Stored API key is corrupted. Please replace it.'
        }
      }
    } catch {
      return {
        configured: false,
        state: 'corrupted',
        updatedAt: await this.readUpdatedAt(metaPath),
        encryptionBackend: 'dpapi',
        message: 'Unable to decrypt stored API key with current Windows credentials. Please replace it.'
      }
    }

    return {
      configured: true,
      state: 'configured',
      updatedAt: await this.readUpdatedAt(metaPath),
      encryptionBackend: 'dpapi'
    }
  }

  /**
   * Validates, DPAPI-encrypts, and atomically stores a new API key.
   * Never logs or returns any portion of `rawKey`.
   */
  async replaceKey(rawKey: string): Promise<ApiKeyStatus> {
    if (typeof rawKey !== 'string') {
      throw new SecretVaultError('VALIDATION_ERROR', 'API key must be a string.')
    }

    const trimmed = rawKey.trim()
    if (trimmed.length < MIN_KEY_LENGTH || trimmed.length > MAX_KEY_LENGTH) {
      throw new SecretVaultError(
        'VALIDATION_ERROR',
        'API key format is invalid (must be between 8 and 4096 characters).'
      )
    }
    if (CONTROL_CHAR_REGEX.test(trimmed)) {
      throw new SecretVaultError(
        'VALIDATION_ERROR',
        'API key must not contain newlines or control characters.'
      )
    }

    const storage = await this.resolveStorage()
    if (!storage.isEncryptionAvailable()) {
      throw new SecretVaultError(
        'ENCRYPTION_UNAVAILABLE',
        'Windows DPAPI encryption is unavailable; refusing to store API key in plaintext.'
      )
    }

    const { keyPath, metaPath } = await this.getPaths()
    const encrypted = storage.encryptString(trimmed)
    const updatedAt = new Date().toISOString()

    await withFileLock(keyPath, async () => {
      await writeFileAtomic(keyPath, encrypted)
      await writeFileAtomic(metaPath, JSON.stringify({ updatedAt } satisfies SecretMetadata, null, 2))
    })

    return {
      configured: true,
      state: 'configured',
      updatedAt,
      encryptionBackend: 'dpapi'
    }
  }

  /**
   * Removes the stored encrypted API key and metadata.
   */
  async clearKey(): Promise<ApiKeyStatus> {
    const { keyPath, metaPath } = await this.getPaths()
    await withFileLock(keyPath, async () => {
      await rm(keyPath, { force: true })
      await rm(metaPath, { force: true })
    })

    const storage = await this.resolveStorage()
    if (!storage.isEncryptionAvailable()) {
      return {
        configured: false,
        state: 'unavailable',
        updatedAt: null,
        encryptionBackend: 'none'
      }
    }

    return {
      configured: false,
      state: 'missing',
      updatedAt: null,
      encryptionBackend: 'dpapi'
    }
  }

  /**
   * Main-process-only scoped accessor for outbound Meta API calls.
   * Ensures the decrypted key stays strictly inside the callback scope.
   */
  async withApiKey<T>(fn: (apiKey: string) => Promise<T>): Promise<T> {
    const storage = await this.resolveStorage()
    if (!storage.isEncryptionAvailable()) {
      throw new SecretVaultError(
        'ENCRYPTION_UNAVAILABLE',
        'Windows DPAPI encryption is unavailable.'
      )
    }

    const { keyPath } = await this.getPaths()
    let encrypted: Buffer
    try {
      encrypted = await withFileLock(keyPath, async () => {
        for (let attempt = 0; ; attempt++) {
          try {
            return await readFile(keyPath)
          } catch (err) {
            const isTransient =
              isErrnoWithCode(err, 'EPERM') ||
              isErrnoWithCode(err, 'EBUSY') ||
              isErrnoWithCode(err, 'EACCES')
            if (!isTransient || attempt >= 5) {
              throw err
            }
            await new Promise((resolve) => setTimeout(resolve, 15 * Math.pow(2, attempt)))
          }
        }
      })
    } catch (err) {
      if (isErrnoWithCode(err, 'ENOENT')) {
        throw new SecretVaultError(
          'KEY_MISSING',
          'No API key is configured. Add your Meta Model API key in Settings.'
        )
      }
      throw new SecretVaultError(
        'KEY_CORRUPTED',
        `Unable to read stored API key: ${redactError(err)}`
      )
    }

    let apiKey: string
    try {
      apiKey = storage.decryptString(encrypted)
    } catch {
      throw new SecretVaultError(
        'KEY_CORRUPTED',
        'Stored API key could not be decrypted. Please replace it.'
      )
    }

    if (!apiKey || apiKey.trim().length === 0) {
      throw new SecretVaultError(
        'KEY_CORRUPTED',
        'Stored API key is empty or corrupted. Please replace it.'
      )
    }

    return await fn(apiKey)
  }
}
