/**
 * Secret redaction utilities for logs, IPC error payloads, and telemetry.
 * Ensures Meta API keys and auth headers never leak out of the main process.
 */

const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  // Meta Model API keys (e.g. LLM_..., LLM|...)
  [/\bLLM[_|][A-Za-z0-9._-]{4,}/g, '[REDACTED_KEY]'],
  // Generic Bearer / Basic authorization tokens
  [/\b(Bearer)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [REDACTED]'],
  [/\b(Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [REDACTED]'],
  // Common sk- style keys
  [/\bsk-[A-Za-z0-9_-]{8,}/g, '[REDACTED_KEY]'],
  // Header/key-value pairs containing secrets
  [/\b(x-api-key)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[REDACTED]'],
  [/\b(authorization)(["']?\s*[:=]\s*["']?)(?:Bearer\s+)?[^\s"',}]+/gi, '$1$2[REDACTED]'],
  [/\b(api[_-]?key)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[REDACTED]'],
  [/\b(meta[_-]?api[_-]?key)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[REDACTED]'],
  [/\b(access[_-]?token)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[REDACTED]'],
  [/\b(client[_-]?secret)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1$2[REDACTED]'],
  [/\b(set-cookie|cookie)(["']?\s*[:=]\s*["']?)[^\r\n"',}]+/gi, '$1$2[REDACTED]']
]

/**
 * Scrubs API keys, Bearer tokens, and auth header values from arbitrary text.
 */
export function redactSecrets(text: string): string {
  if (!text) return text
  let result = text
  for (const [pattern, replacement] of REDACTION_PATTERNS) {
    result = result.replace(pattern, replacement)
  }
  return result
}

/**
 * Converts an unknown thrown value into a redacted, human-readable error message.
 */
export function redactError(error: unknown): string {
  if (error instanceof Error) {
    return redactSecrets(error.message || error.name)
  }
  if (typeof error === 'string') {
    return redactSecrets(error)
  }
  try {
    return redactSecrets(String(error))
  } catch {
    return 'Unknown error'
  }
}

/**
 * Deeply redacts all string values in a plain object or array.
 */
export function redactObject<T>(value: T, seen: WeakSet<object> = new WeakSet()): T {
  if (typeof value === 'string') {
    return redactSecrets(value) as unknown as T
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSecrets(value.message || value.name)
    } as unknown as T
  }
  if (value !== null && typeof value === 'object') {
    if (seen.has(value)) {
      return '[Circular]' as unknown as T
    }
    seen.add(value)
    if (Array.isArray(value)) {
      return value.map((item) => redactObject(item, seen)) as unknown as T
    }
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value)) {
      const lower = key.toLowerCase()
      if (
        lower === 'authorization' ||
        lower === 'x-api-key' ||
        lower === 'apikey' ||
        lower === 'api_key' ||
        lower === 'meta_api_key' ||
        lower === 'meta-api-key' ||
        lower === 'token' ||
        lower === 'access_token' ||
        lower === 'client_secret' ||
        lower === 'cookie' ||
        lower === 'set-cookie'
      ) {
        out[key] = '[REDACTED]'
      } else {
        out[key] = redactObject(val, seen)
      }
    }
    return out as T
  }
  return value
}
