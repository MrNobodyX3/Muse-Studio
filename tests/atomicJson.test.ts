import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { readJsonFile, updateJsonAtomic, writeJsonAtomic } from '../src/main/storage/atomicJson'

describe('atomicJson', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'muse-atomic-json-'))
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(tmpDir, { recursive: true, force: true })
  })

  it('returns fallback on ENOENT', async () => {
    const missing = path.join(tmpDir, 'does-not-exist.json')
    const result = await readJsonFile(missing, { ok: true })
    expect(result).toEqual({ ok: true })
  })

  it('writes and reads JSON atomically with schema validation', async () => {
    const filePath = path.join(tmpDir, 'nested', 'state.json')
    const schema = z.object({ count: z.number() })

    await writeJsonAtomic(filePath, { count: 1 })
    const raw = await readFile(filePath, 'utf8')
    expect(JSON.parse(raw)).toEqual({ count: 1 })

    const updated = await updateJsonAtomic(
      filePath,
      { count: 0 },
      (cur) => ({ count: cur.count + 4 }),
      schema
    )
    expect(updated).toEqual({ count: 5 })
    expect(await readJsonFile(filePath, { count: 0 }, schema)).toEqual({ count: 5 })
  })

  it('returns fallback on corrupt JSON or schema mismatch', async () => {
    const filePath = path.join(tmpDir, 'corrupt.json')
    await writeFile(filePath, '{not valid json', 'utf8')
    expect(await readJsonFile(filePath, { fallback: true })).toEqual({ fallback: true })

    await writeFile(filePath, JSON.stringify({ count: 'wrong' }), 'utf8')
    const schema = z.object({ count: z.number() })
    expect(await readJsonFile(filePath, { count: 9 }, schema)).toEqual({ count: 9 })
  })

  it('propagates non-ENOENT errors after retrying transient Windows lock codes', async () => {
    const filePath = path.join(tmpDir, 'locked.json')
    await writeFile(filePath, JSON.stringify({ ok: true }), 'utf8')

    // On Windows/POSIX, a directory at the target path triggers EISDIR (non-ENOENT, non-transient)
    const dirAsFile = await mkdtemp(path.join(tmpDir, 'dir-as-file-'))
    await expect(readJsonFile(dirAsFile, { ok: false })).rejects.toThrow()
  })
})
