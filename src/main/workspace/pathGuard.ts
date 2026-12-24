import path from 'path'

export class PathGuardError extends Error {
  readonly code = 'PATH_FORBIDDEN' as const

  constructor(message: string) {
    super(message)
    this.name = 'PathGuardError'
  }
}

export const WINDOWS_RESERVED_NAMES: ReadonlySet<string> = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9'
])

const INVALID_SEGMENT_CHARS = /[<>:"|?*\x00-\x1F]/
const DRIVE_PREFIX_REGEX = /^[A-Za-z]:/

/**
 * Checks whether a single filename or folder segment matches a Windows reserved device name
 * (including with an extension, e.g. `CON.txt` or `nul.json`).
 */
export function isWindowsReservedName(segment: string): boolean {
  const trimmed = segment.trim()
  if (!trimmed) return false
  const baseName = trimmed.split('.')[0].toUpperCase()
  return WINDOWS_RESERVED_NAMES.has(baseName)
}

/**
 * Validates a single path segment (no traversal, invalid chars, reserved names, or trailing dots/spaces).
 */
function validateSegment(segment: string): void {
  if (!segment || segment === '.' || segment === '..') {
    throw new PathGuardError(`Forbidden path segment: "${segment}"`)
  }
  if (INVALID_SEGMENT_CHARS.test(segment)) {
    throw new PathGuardError(`Path segment contains invalid characters: "${segment}"`)
  }
  if (segment.endsWith('.') || segment.endsWith(' ')) {
    throw new PathGuardError(`Path segment cannot end with a dot or space: "${segment}"`)
  }
  if (isWindowsReservedName(segment)) {
    throw new PathGuardError(`Reserved Windows name is not allowed: "${segment}"`)
  }
}

/**
 * Splits and validates a relative POSIX/Windows subpath.
 */
function splitAndValidateRelative(relativePath: string): string[] {
  if (typeof relativePath !== 'string' || relativePath.length === 0) {
    throw new PathGuardError('Relative path must be a non-empty string.')
  }
  if (relativePath.includes('\0')) {
    throw new PathGuardError('Path must not contain null bytes.')
  }
  if (
    path.isAbsolute(relativePath) ||
    DRIVE_PREFIX_REGEX.test(relativePath) ||
    relativePath.startsWith('\\') ||
    relativePath.startsWith('/')
  ) {
    throw new PathGuardError('Absolute paths are not allowed inside a project.')
  }

  const normalizedSlashes = relativePath.replace(/\\/g, '/')
  const segments = normalizedSlashes.split('/').filter((s) => s.length > 0)
  if (segments.length === 0) {
    throw new PathGuardError('Relative path must target a file or folder inside the project.')
  }
  for (const seg of segments) {
    validateSegment(seg)
  }
  return segments
}

/**
 * Validates and normalizes an output subfolder name (single or nested relative path).
 * Returns a clean POSIX-style relative string, e.g. `"images"` or `"campaign/hero"`.
 */
export function validateSubfolderName(subfolder: string): string {
  const trimmed = subfolder.trim()
  const segments = splitAndValidateRelative(trimmed)
  return segments.join('/')
}

/**
 * Resolves `relativePath` strictly inside `projectRoot`.
 * Throws `PathGuardError` on traversal, absolute paths, drive escapes, invalid chars,
 * or Windows reserved names.
 */
export function resolveSafeProjectPath(projectRoot: string, relativePath: string): string {
  if (!projectRoot || typeof projectRoot !== 'string') {
    throw new PathGuardError('Project root path is required.')
  }
  if (projectRoot.includes('\0')) {
    throw new PathGuardError('Project root path must not contain null bytes.')
  }

  const segments = splitAndValidateRelative(relativePath)
  const resolvedRoot = path.resolve(projectRoot)
  const resolvedTarget = path.resolve(resolvedRoot, ...segments)

  const cmpRoot = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot
  const cmpTarget = process.platform === 'win32' ? resolvedTarget.toLowerCase() : resolvedTarget
  const rootWithSep = cmpRoot.endsWith(path.sep) ? cmpRoot : cmpRoot + path.sep

  if (cmpTarget !== cmpRoot && !cmpTarget.startsWith(rootWithSep)) {
    throw new PathGuardError('Resolved path escapes the project directory.')
  }

  return resolvedTarget
}

/**
 * Converts an absolute path inside `projectRoot` to a POSIX-style relative path.
 * Throws `PathGuardError` if `absolutePath` is outside `projectRoot`.
 */
export function toProjectRelativePath(projectRoot: string, absolutePath: string): string {
  const resolvedRoot = path.resolve(projectRoot)
  const resolvedTarget = path.resolve(absolutePath)
  const cmpRoot = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot
  const cmpTarget = process.platform === 'win32' ? resolvedTarget.toLowerCase() : resolvedTarget
  const rootWithSep = cmpRoot.endsWith(path.sep) ? cmpRoot : cmpRoot + path.sep

  if (!cmpTarget.startsWith(rootWithSep)) {
    throw new PathGuardError('Target path is outside the project directory.')
  }

  return path.relative(resolvedRoot, resolvedTarget).split(path.sep).join('/')
}

/**
 * Produces a filesystem-safe filename base (no extension, no reserved names, no invalid chars).
 */
export function sanitizeFileName(name: string, fallback = 'asset'): string {
  const cleaned = name
    .normalize('NFKD')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-. ]+|[-. ]+$/g, '')
    .slice(0, 64)

  if (!cleaned || isWindowsReservedName(cleaned)) {
    return fallback
  }
  return cleaned
}
