import { randomUUID } from 'crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'fs/promises'
import path from 'path'
import type { ZodType } from 'zod'

const fileLocks = new Map<string, Promise<unknown>>()

function getLockKey(filePath: string): string {
  const resolved = path.resolve(filePath)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Serializes async operations targeting the same file path via an in-process FIFO queue.
 */
export async function withFileLock<T>(filePath: string, fn: () => Promise<T>): Promise<T> {
  const key = getLockKey(filePath)
  const previous = fileLocks.get(key) ?? Promise.resolve()

  let release!: () => void
  const current = new Promise<void>((resolve) => {
    release = resolve
  })

  const chained = previous.then(() => current, () => current)
  fileLocks.set(key, chained)

  await previous.catch(() => undefined)
  try {
    return await fn()
  } finally {
    release()
    if (fileLocks.get(key) === chained) {
      fileLocks.delete(key)
    }
  }
}

async function renameWithWindowsRetry(src: string, dest: string, maxAttempts = 6): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(src, dest)
      return
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? (err as { code?: unknown }).code
          : undefined
      const isTransient = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES'
      if (!isTransient || attempt >= maxAttempts - 1) {
        throw err
      }
      await new Promise((resolve) => setTimeout(resolve, 15 * Math.pow(2, attempt)))
    }
  }
}

async function writeJsonAtomicUnlocked<T>(filePath: string, data: T): Promise<void> {
  const dir = path.dirname(filePath)
  await mkdir(dir, { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  const serialized = JSON.stringify(data, null, 2)
  try {
    await writeFile(tmpPath, serialized, 'utf8')
    await renameWithWindowsRetry(tmpPath, filePath)
  } catch (err) {
    await rm(tmpPath, { force: true }).catch(() => undefined)
    throw err
  }
}

async function readFileWithWindowsRetry(filePath: string, maxAttempts = 4): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await readFile(filePath, 'utf8')
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? (err as { code?: unknown }).code
          : undefined
      const isTransient = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES'
      if (!isTransient || attempt >= maxAttempts - 1) {
        throw err
      }
      await new Promise((resolve) => setTimeout(resolve, 15 * Math.pow(2, attempt)))
    }
  }
}

async function readJsonFileUnlocked<T>(
  filePath: string,
  fallback: T,
  schema?: ZodType<T>
): Promise<T> {
  let raw: string
  try {
    raw = await readFileWithWindowsRetry(filePath)
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? (err as { code?: unknown }).code
        : undefined
    if (code === 'ENOENT') {
      return fallback
    }
    throw err
  }

  try {
    const parsed: unknown = JSON.parse(raw)
    if (schema) {
      const result = schema.safeParse(parsed)
      return result.success ? result.data : fallback
    }
    return parsed as T
  } catch {
    return fallback
  }
}

/**
 * Atomically writes JSON to `filePath` using a per-path mutex queue + `.tmp` + rename.
 */
export async function writeJsonAtomic<T>(filePath: string, data: T): Promise<void> {
  return withFileLock(filePath, () => writeJsonAtomicUnlocked(filePath, data))
}

/**
 * Reads JSON from `filePath`, returning `fallback` on missing/corrupt/invalid data.
 */
export async function readJsonFile<T>(
  filePath: string,
  fallback: T,
  schema?: ZodType<T>
): Promise<T> {
  return readJsonFileUnlocked(filePath, fallback, schema)
}

/**
 * Atomically reads, transforms, and writes JSON under a single per-path mutex lock.
 */
export async function updateJsonAtomic<T>(
  filePath: string,
  fallback: T,
  updater: (current: T) => T | Promise<T>,
  schema?: ZodType<T>
): Promise<T> {
  return withFileLock(filePath, async () => {
    const current = await readJsonFileUnlocked(filePath, fallback, schema)
    const next = await updater(current)
    await writeJsonAtomicUnlocked(filePath, next)
    return next
  })
}
