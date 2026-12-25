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
})
