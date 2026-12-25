import { META_API_BASE_URL } from '@shared/modelCatalog'
import type { IpcErrorCode, IpcErrorPayload } from '@shared/types'

export interface SecretProvider {
  withApiKey<T>(fn: (apiKey: string) => Promise<T>): Promise<T>
}

export type RedactorFn = (input: string) => string

export interface RetryInfo {
  attempt: number
  maxRetries: number
  retryAfterMs: number
  statusCode: number
  message: string
}

export type HttpBody =
  | string
  | FormData
  | URLSearchParams
  | Blob
  | ArrayBuffer
  | Uint8Array
  | ReadableStream<Uint8Array>
  | null

export interface HttpRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  headers?: Record<string, string>
  body?: HttpBody
  json?: unknown
  signal?: AbortSignal
  timeoutMs?: number
  maxRetries?: number
  baseBackoffMs?: number
  authenticated?: boolean
  onRetry?: (info: RetryInfo) => void
}

export interface MetaHttpClientOptions {
  baseUrl?: string
  secretProvider: SecretProvider
  redact?: RedactorFn
  fetchImpl?: typeof fetch
  defaultMaxRetries?: number
  defaultBaseBackoffMs?: number
  beforeRequest?: () => Promise<void> | void
}

function defaultRedact(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]')
    .replace(/LLM_[A-Za-z0-9_\-]+/g, '[REDACTED_KEY]')
    .replace(/(x-api-key["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, '$1[REDACTED]')
}

export class MetaApiError extends Error {
  readonly code: IpcErrorCode
  readonly statusCode?: number
  readonly retryAfterMs?: number

  constructor(
    code: IpcErrorCode,
    message: string,
    options?: { statusCode?: number; retryAfterMs?: number; cause?: unknown }
  ) {
    super(message, options?.cause !== undefined ? { cause: options.cause } : undefined)
    this.name = 'MetaApiError'
    this.code = code
    this.statusCode = options?.statusCode
    this.retryAfterMs = options?.retryAfterMs
  }

  toPayload(): IpcErrorPayload {
    return {
      code: this.code,
      message: this.message,
      ...(this.statusCode !== undefined ? { statusCode: this.statusCode } : {})
    }
  }
}

export function isAbortError(error: unknown): boolean {
  if (!error) return false
  if (error instanceof DOMException && error.name === 'AbortError') return true
  if (error instanceof Error && error.name === 'AbortError') return true
  return false
}

export function parseRetryAfterMs(headerValue: string | null, maxMs = 120_000): number | undefined {
  if (!headerValue) return undefined
  const trimmed = headerValue.trim()
  if (!trimmed) return undefined

  const seconds = Number(trimmed)
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(maxMs, Math.round(seconds * 1000))
  }

  const parsedDate = Date.parse(trimmed)
  if (!Number.isNaN(parsedDate)) {
    const delta = parsedDate - Date.now()
    return delta > 0 ? Math.min(maxMs, Math.round(delta)) : 0
  }

  return undefined
}

export function computeBackoffMs(attempt: number, baseMs = 500, maxMs = 30_000): number {
  const exponential = baseMs * Math.pow(2, attempt)
  const jittered = exponential * (0.75 + Math.random() * 0.5)
  return Math.min(maxMs, Math.round(jittered))
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve()
  if (signal?.aborted) {
    return Promise.reject(new MetaApiError('CANCELLED', 'Request was cancelled.'))
  }
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new MetaApiError('CANCELLED', 'Request was cancelled.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function mapStatusToErrorCode(statusCode: number): IpcErrorCode {
  if (statusCode === 401 || statusCode === 403) return 'UNAUTHORIZED'
  if (statusCode === 404) return 'NOT_FOUND'
  if (statusCode === 409) return 'CONFLICT'
  if (statusCode === 429) return 'RATE_LIMITED'
  if (statusCode >= 400 && statusCode < 500) return 'API_ERROR'
  return 'API_ERROR'
}

export function mapErrorToMetaApiError(
  error: unknown,
  redact: RedactorFn = defaultRedact
): MetaApiError {
  if (error instanceof MetaApiError) {
    return new MetaApiError(error.code, redact(error.message), {
      statusCode: error.statusCode,
      retryAfterMs: error.retryAfterMs,
      cause: error.cause
    })
  }
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'BUDGET_LIMIT_EXCEEDED'
  ) {
    const message = error instanceof Error ? error.message : String(error)
    return new MetaApiError('BUDGET_LIMIT_EXCEEDED', redact(message))
  }
  if (isAbortError(error)) {
    return new MetaApiError('CANCELLED', 'Request was cancelled.')
  }
  const message = error instanceof Error ? error.message : String(error)
  const safeMessage = redact(message)

  // Detect common SecretVault error messages without coupling directly to its class.
  const lower = safeMessage.toLowerCase()
  if (lower.includes('no api key') || lower.includes('key missing') || lower.includes('not configured')) {
    return new MetaApiError('KEY_MISSING', safeMessage)
  }
  if (lower.includes('corrupt')) {
    return new MetaApiError('KEY_CORRUPTED', safeMessage)
  }
  if (lower.includes('encryption unavailable') || lower.includes('dpapi')) {
    return new MetaApiError('ENCRYPTION_UNAVAILABLE', safeMessage)
  }
  if (
    lower.includes('fetch failed') ||
    lower.includes('enotfound') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('etimedout') ||
    lower.includes('network')
  ) {
    return new MetaApiError('NETWORK_ERROR', safeMessage)
  }
  return new MetaApiError('INTERNAL_ERROR', safeMessage)
}

export class MetaHttpClient {
  readonly baseUrl: string
  readonly secretProvider: SecretProvider
  readonly redact: RedactorFn
  private readonly fetchImpl: typeof fetch
  private readonly defaultMaxRetries: number
  private readonly defaultBaseBackoffMs: number
  private readonly beforeRequest?: () => Promise<void> | void

  constructor(options: MetaHttpClientOptions) {
    this.baseUrl = (options.baseUrl ?? META_API_BASE_URL).replace(/\/+$/, '')
    this.secretProvider = options.secretProvider
    this.redact = options.redact ?? defaultRedact
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.defaultMaxRetries = options.defaultMaxRetries ?? 3
    this.defaultBaseBackoffMs = options.defaultBaseBackoffMs ?? 500
    this.beforeRequest = options.beforeRequest
  }

  resolveUrl(pathOrUrl: string): string {
    if (/^https?:\/\//i.test(pathOrUrl)) {
      return pathOrUrl
    }
    const normalizedPath = pathOrUrl.startsWith('/') ? pathOrUrl : `/${pathOrUrl}`
    return `${this.baseUrl}${normalizedPath}`
  }

  private async extractErrorMessage(response: Response): Promise<string> {
    let raw = ''
    try {
      raw = await response.text()
    } catch {
      return `HTTP ${response.status} ${response.statusText}`.trim()
    }
    if (!raw) {
      return `HTTP ${response.status} ${response.statusText}`.trim()
    }
    try {
      const parsed = JSON.parse(raw) as { error?: { message?: string }; message?: string }
      const msg = parsed?.error?.message ?? parsed?.message
      if (typeof msg === 'string' && msg.trim()) {
        return this.redact(msg.trim())
      }
    } catch {
      // Plain text error body
    }
    return this.redact(raw.slice(0, 600).trim())
  }

  /**
   * Executes an HTTP request with Bearer auth (via SecretVault.withApiKey),
   * AbortController support, optional timeout, and HTTP 429 retry backoff.
   */
  async request(pathOrUrl: string, options: HttpRequestOptions = {}): Promise<Response> {
    if (options.signal?.aborted) {
      throw new MetaApiError('CANCELLED', 'Request was cancelled.')
    }
    if (this.beforeRequest) {
      await this.beforeRequest()
    }
    const url = this.resolveUrl(pathOrUrl)
    const method = options.method ?? 'GET'
    const authenticated = options.authenticated ?? true
    const maxRetries = options.maxRetries ?? this.defaultMaxRetries
    const baseBackoffMs = options.baseBackoffMs ?? this.defaultBaseBackoffMs

    const executeWithHeaders = async (authHeader?: string): Promise<Response> => {
      const headers = new Headers(options.headers)
      if (authHeader) {
        headers.set('Authorization', authHeader)
      }
      let body: HttpBody | undefined = options.body
      if (options.json !== undefined) {
        if (!headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json')
        }
        body = JSON.stringify(options.json)
      }
      const isReplayableBody = !(typeof ReadableStream !== 'undefined' && body instanceof ReadableStream)

      for (let attempt = 0; ; attempt++) {
        if (options.signal?.aborted) {
          throw new MetaApiError('CANCELLED', 'Request was cancelled.')
        }

        const attemptController = new AbortController()
        let timedOut = false
        let timeoutId: ReturnType<typeof setTimeout> | undefined

        const onExternalAbort = () => attemptController.abort()
        if (options.signal) {
          options.signal.addEventListener('abort', onExternalAbort, { once: true })
        }
        if (options.timeoutMs && options.timeoutMs > 0) {
          timeoutId = setTimeout(() => {
            timedOut = true
            attemptController.abort()
          }, options.timeoutMs)
        }

        let response: Response
        try {
          response = await this.fetchImpl(url, {
            method,
            headers,
            body,
            signal: attemptController.signal
          })
        } catch (err) {
          if (timeoutId) clearTimeout(timeoutId)
          if (options.signal) options.signal.removeEventListener('abort', onExternalAbort)

          if (timedOut) {
            throw new MetaApiError('NETWORK_ERROR', `Request timed out after ${options.timeoutMs}ms.`)
          }
          if (isAbortError(err) || options.signal?.aborted) {
            throw new MetaApiError('CANCELLED', 'Request was cancelled.')
          }
          const msg = err instanceof Error ? err.message : String(err)
          throw new MetaApiError('NETWORK_ERROR', this.redact(msg), { cause: err })
        }

        if (timeoutId) clearTimeout(timeoutId)
        if (options.signal) options.signal.removeEventListener('abort', onExternalAbort)

        if (response.ok) {
          return response
        }

        if (response.status === 429 && isReplayableBody && attempt < maxRetries) {
          const retryAfterHeader = parseRetryAfterMs(response.headers.get('retry-after'))
          const retryAfterMs = retryAfterHeader ?? computeBackoffMs(attempt, baseBackoffMs)
          // Drain error body so sockets can be reused cleanly.
          const errMessage = await this.extractErrorMessage(response)
          options.onRetry?.({
            attempt: attempt + 1,
            maxRetries,
            retryAfterMs,
            statusCode: 429,
            message: errMessage || `Rate limited (429). Retrying in ${retryAfterMs}ms.`
          })
          await sleepWithAbort(retryAfterMs, options.signal)
          continue
        }

        const retryAfterMs =
          response.status === 429
            ? parseRetryAfterMs(response.headers.get('retry-after'))
            : undefined
        const errorMessage = await this.extractErrorMessage(response)
        throw new MetaApiError(mapStatusToErrorCode(response.status), errorMessage, {
          statusCode: response.status,
          retryAfterMs
        })
      }
    }

    if (!authenticated) {
      return executeWithHeaders(undefined)
    }

    try {
      return await this.secretProvider.withApiKey((apiKey) =>
        executeWithHeaders(`Bearer ${apiKey}`)
      )
    } catch (error) {
      throw mapErrorToMetaApiError(error, this.redact)
    }
  }

  async requestJson<T>(pathOrUrl: string, options: HttpRequestOptions = {}): Promise<T> {
    const response = await this.request(pathOrUrl, options)
    try {
      return (await response.json()) as T
    } catch (error) {
      throw new MetaApiError(
        'API_ERROR',
        this.redact(`Failed to parse JSON response: ${error instanceof Error ? error.message : String(error)}`)
      )
    }
  }

  async requestUnauthenticated(pathOrUrl: string, options: HttpRequestOptions = {}): Promise<Response> {
    return this.request(pathOrUrl, { ...options, authenticated: false })
  }

  async downloadBinary(pathOrUrl: string, options: HttpRequestOptions = {}): Promise<Buffer> {
    const response = await this.request(pathOrUrl, options)
    const arrayBuffer = await response.arrayBuffer()
    return Buffer.from(arrayBuffer)
  }
}
