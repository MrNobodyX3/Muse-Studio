import { mkdtemp, readFile, rm, writeFile, mkdir } from 'fs/promises'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { redactError, redactObject, redactSecrets } from '../src/main/security/redact'
import {
  SecretVault,
  SecretVaultError,
  type SafeStorageAdapter
} from '../src/main/security/secretVault'

function createMockSafeStorage(options: { available?: boolean; corruptDecrypt?: boolean } = {}): SafeStorageAdapter {
  const prefix = Buffer.from('MOCK_DPAPI_V1:')
  return {
    isEncryptionAvailable: () => options.available ?? true,
    encryptString: (plainText: string) => {
      const encoded = Buffer.from(plainText, 'utf8').map((byte) => byte ^ 0x5a)
      return Buffer.concat([prefix, encoded])
    },
    decryptString: (encrypted: Buffer) => {
      if (options.corruptDecrypt) {
        throw new Error('DPAPI decryption failed')
      }
      if (!encrypted.subarray(0, prefix.length).equals(prefix)) {
        throw new Error('Invalid ciphertext header')
      }
      const body = encrypted.subarray(prefix.length)
      const decoded = Buffer.from(body.map((byte) => byte ^ 0x5a))
      return decoded.toString('utf8')
    }
  }
}

describe('secretVault & redact', () => {
  let tempDir: string

  beforeEach(async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'muse-vault-test-'))
  })

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true })
  })

  it('reports missing status when no key is stored', async () => {
    const vault = new SecretVault({
      userDataPath: tempDir,
      storage: createMockSafeStorage()
    })
    const status = await vault.getStatus()
    expect(status).toEqual({
      configured: false,
      state: 'missing',
      updatedAt: null,
      encryptionBackend: 'dpapi'
    })
  })

  it('guarantees zero-read status: never returns raw key, prefix, suffix, or length', async () => {
    const rawKey = 'LLM_superSecretMetaKey9876543210XYZ'
    const vault = new SecretVault({
      userDataPath: tempDir,
      storage: createMockSafeStorage()
    })

    const replaceStatus = await vault.replaceKey(rawKey)
    const readStatus = await vault.getStatus()

    for (const status of [replaceStatus, readStatus]) {
      expect(status.configured).toBe(true)
      expect(status.state).toBe('configured')
      expect(status.encryptionBackend).toBe('dpapi')
      expect(typeof status.updatedAt).toBe('string')

      const allowedKeys = new Set(['configured', 'state', 'updatedAt', 'encryptionBackend', 'message'])
      for (const key of Object.keys(status)) {
        expect(allowedKeys.has(key)).toBe(true)
      }

      const serialized = JSON.stringify(status)
      expect(serialized).not.toContain(rawKey)
      expect(serialized).not.toContain(rawKey.slice(0, 6))
      expect(serialized).not.toContain(rawKey.slice(-6))
      expect(serialized).not.toContain('LLM_')

      // Check length against non-timestamp fields so ISO seconds never cause a false positive
      const { updatedAt: _ignored, ...withoutTimestamp } = status
      expect(JSON.stringify(withoutTimestamp)).not.toContain(String(rawKey.length))
    }

    // Verify file on disk is NOT plaintext
    const diskBytes = await readFile(path.join(tempDir, 'secrets', 'meta-api-key.bin'))
    expect(diskBytes.toString('utf8')).not.toContain(rawKey)

    // Verify withApiKey receives the exact decrypted key inside scope
    const result = await vault.withApiKey(async (apiKey) => {
      expect(apiKey).toBe(rawKey)
      return 'ok'
    })
    expect(result).toBe('ok')
  })

  it('replaceKey overwrites cleanly and clearKey deletes stored secret', async () => {
    const firstKey = 'LLM_firstSecretKey1111111111'
    const secondKey = 'LLM_secondSecretKey2222222222'
    const vault = new SecretVault({
      userDataPath: tempDir,
      storage: createMockSafeStorage()
    })

    await vault.replaceKey(firstKey)
    await vault.replaceKey(secondKey)

    const seen = await vault.withApiKey(async (k) => k)
    expect(seen).toBe(secondKey)

    const cleared = await vault.clearKey()
    expect(cleared).toEqual({
      configured: false,
      state: 'missing',
      updatedAt: null,
      encryptionBackend: 'dpapi'
    })

    await expect(vault.withApiKey(async (k) => k)).rejects.toMatchObject({
      code: 'KEY_MISSING'
    })
  })

  it('handles corrupted or empty blobs gracefully without crashing', async () => {
    const secretsDir = path.join(tempDir, 'secrets')
    await mkdir(secretsDir, { recursive: true })
    const keyPath = path.join(secretsDir, 'meta-api-key.bin')

    const vault = new SecretVault({
      userDataPath: tempDir,
      storage: createMockSafeStorage()
    })

    // Empty file
    await writeFile(keyPath, Buffer.alloc(0))
    const emptyStatus = await vault.getStatus()
    expect(emptyStatus.configured).toBe(false)
    expect(emptyStatus.state).toBe('corrupted')
    await expect(vault.withApiKey(async (k) => k)).rejects.toMatchObject({
      code: 'KEY_CORRUPTED'
    })

    // Unreadable ciphertext
    await writeFile(keyPath, Buffer.from('garbage-not-dpapi-data'))
    const corruptStatus = await vault.getStatus()
    expect(corruptStatus.configured).toBe(false)
    expect(corruptStatus.state).toBe('corrupted')
    await expect(vault.withApiKey(async (k) => k)).rejects.toMatchObject({
      code: 'KEY_CORRUPTED'
    })
  })

  it('refuses plaintext storage when safeStorage encryption is unavailable', async () => {
    const vault = new SecretVault({
      userDataPath: tempDir,
      storage: createMockSafeStorage({ available: false })
    })

    const status = await vault.getStatus()
    expect(status.configured).toBe(false)
    expect(status.state).toBe('unavailable')
    expect(status.encryptionBackend).toBe('none')

    await expect(vault.replaceKey('LLM_validKey12345678')).rejects.toBeInstanceOf(SecretVaultError)
    await expect(vault.replaceKey('LLM_validKey12345678')).rejects.toMatchObject({
      code: 'ENCRYPTION_UNAVAILABLE'
    })
  })

  it('rejects invalid key formats without leaking the input', async () => {
    const vault = new SecretVault({
      userDataPath: tempDir,
      storage: createMockSafeStorage()
    })

    await expect(vault.replaceKey('short')).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    await expect(vault.replaceKey('LLM_bad\nnewlineKey')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR'
    })
  })

  describe('redactSecrets / redactError / redactObject', () => {
    it('redacts LLM_ keys, Bearer/Basic tokens, sk- keys, and auth headers', () => {
      const sample = [
        'Failed with key LLM_abcdef1234567890',
        'LLM|pipeSecret9999',
        'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload',
        'Authorization: Basic dXNlcjpwYXNz',
        'x-api-key: my-super-secret-value',
        'api_key="another-secret-value"',
        'openai sk-1234567890abcdef'
      ].join(' | ')

      const redacted = redactSecrets(sample)
      expect(redacted).not.toContain('LLM_abcdef1234567890')
      expect(redacted).not.toContain('LLM|pipeSecret9999')
      expect(redacted).not.toContain('eyJhbGciOiJIUzI1NiJ9.payload')
      expect(redacted).not.toContain('dXNlcjpwYXNz')
      expect(redacted).not.toContain('my-super-secret-value')
      expect(redacted).not.toContain('another-secret-value')
      expect(redacted).not.toContain('sk-1234567890abcdef')
      expect(redacted).toContain('[REDACTED')
    })

    it('redactError handles Error instances, strings, and objects', () => {
      const err = new Error('HTTP 401 with Bearer secretToken12345 and LLM_secretKey12345')
      const message = redactError(err)
      expect(message).not.toContain('secretToken12345')
      expect(message).not.toContain('LLM_secretKey12345')
      expect(message).toContain('[REDACTED')

      expect(redactError('Bad x-api-key=secret123')).not.toContain('secret123')
      expect(redactError(null)).toBe('null')
    })

    it('redactObject scrubs sensitive keys and nested string values', () => {
      const obj = redactObject({
        Authorization: 'Bearer abcdef123456',
        'x-api-key': 'LLM_secret99999',
        apiKey: 'raw-key',
        nested: {
          note: 'used LLM_nestedKey77777 in call'
        },
        list: ['Bearer tokenInArray12345']
      })

      expect(obj.Authorization).toBe('[REDACTED]')
      expect(obj['x-api-key']).toBe('[REDACTED]')
      expect(obj.apiKey).toBe('[REDACTED]')
      expect(obj.nested.note).not.toContain('LLM_nestedKey77777')
      expect(obj.list[0]).not.toContain('tokenInArray12345')
    })
  })
})
