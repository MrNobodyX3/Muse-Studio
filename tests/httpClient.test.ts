import { describe, expect, it, vi } from 'vitest'
import {
  MetaApiError,
  MetaHttpClient,
  mapErrorToMetaApiError,
  parseRetryAfterMs
} from '../src/main/api/httpClient'

const mockSecretProvider = {
  withApiKey: async <T>(fn: (apiKey: string) => Promise<T>): Promise<T> => fn('LLM_test_key_12345')
}

describe('parseRetryAfterMs', () => {
  it('clamps numeric Retry-After values above 120s to 120_000 ms', () => {
    expect(parseRetryAfterMs('999')).toBe(120_000)
    expect(parseRetryAfterMs('120')).toBe(120_000)
    expect(parseRetryAfterMs('5')).toBe(5_000)
  })

  it('clamps HTTP-date Retry-After values far in the future to 120_000 ms', () => {
    const farFuture = new Date(Date.now() + 600_000).toUTCString()
    expect(parseRetryAfterMs(farFuture)).toBe(120_000)
  })

  it('returns 0 for past HTTP-date values and undefined for invalid input', () => {
    const past = new Date(Date.now() - 10_000).toUTCString()
    expect(parseRetryAfterMs(past)).toBe(0)
    expect(parseRetryAfterMs(null)).toBeUndefined()
    expect(parseRetryAfterMs('not-a-number')).toBeUndefined()
  })
})

describe('mapErrorToMetaApiError', () => {
  it('preserves cause when cloning an existing MetaApiError', () => {
    const rootCause = new Error('socket hang up')
    const original = new MetaApiError('NETWORK_ERROR', 'Request failed with Bearer secret123', {
      statusCode: 502,
      retryAfterMs: 1000,
      cause: rootCause
    })

    const mapped = mapErrorToMetaApiError(original)
    expect(mapped).toBeInstanceOf(MetaApiError)
    expect(mapped.code).toBe('NETWORK_ERROR')
    expect(mapped.statusCode).toBe(502)
    expect(mapped.retryAfterMs).toBe(1000)
    expect(mapped.cause).toBe(rootCause)
    expect(mapped.message).toContain('[REDACTED]')
  })
})

describe('MetaHttpClient.request', () => {
  it('checks options.signal.aborted before invoking beforeRequest', async () => {
    const beforeRequest = vi.fn()
    const fetchImpl = vi.fn()
    const client = new MetaHttpClient({
      secretProvider: mockSecretProvider,
      beforeRequest,
      fetchImpl: fetchImpl as unknown as typeof fetch
    })

    const controller = new AbortController()
    controller.abort()

    await expect(
      client.request('/models', { signal: controller.signal })
    ).rejects.toMatchObject({ code: 'CANCELLED' })

    expect(beforeRequest).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('skips 429 retries when the request body is a ReadableStream', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(JSON.stringify({ error: { message: 'rate limited' } }), {
        status: 429,
        headers: { 'retry-after': '1' }
      })
    })
    const onRetry = vi.fn()
    const client = new MetaHttpClient({
      secretProvider: mockSecretProvider,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      defaultMaxRetries: 3
    })

    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(new TextEncoder().encode('hello'))
        ctrl.close()
      }
    })

    await expect(
      client.request('/upload', {
        method: 'POST',
        body: stream,
        onRetry
      })
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', statusCode: 429 })

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(onRetry).not.toHaveBeenCalled()
  })

  it('retries transient 503 responses and succeeds', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'service unavailable' } }), { status: 503 })
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }))
    const onRetry = vi.fn()
    const client = new MetaHttpClient({
      secretProvider: mockSecretProvider,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      defaultMaxRetries: 2,
      defaultBaseBackoffMs: 1
    })

    const res = await client.requestJson<{ ok: boolean }>('/models', { onRetry })
    expect(res.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry.mock.calls[0][0].statusCode).toBe(503)
  })

  it('maps 400 error envelope fields to VALIDATION_ERROR and parses x-ratelimit headers', async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: {
            message: 'Invalid reasoning_effort',
            type: 'invalid_request_error',
            param: 'reasoning_effort',
            code: 'invalid_value'
          }
        }),
        {
          status: 400,
          headers: {
            'x-ratelimit-limit-requests': '100',
            'x-ratelimit-remaining-requests': '99'
          }
        }
      )
    })
    const onRateLimit = vi.fn()
    const client = new MetaHttpClient({
      secretProvider: mockSecretProvider,
      fetchImpl: fetchImpl as unknown as typeof fetch,
      onRateLimit
    })

    await expect(client.request('/chat/completions')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR',
      statusCode: 400,
      errorType: 'invalid_request_error',
      errorParam: 'reasoning_effort',
      errorCode: 'invalid_value'
    })
    expect(onRateLimit).toHaveBeenCalledWith({
      limitRequests: 100,
      remainingRequests: 99,
      limitTokens: undefined,
      remainingTokens: undefined
    })
  })
})
