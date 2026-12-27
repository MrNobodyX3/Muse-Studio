import { describe, expect, it } from 'vitest'
import { redactError, redactObject, redactSecrets } from '../src/main/security/redact'

describe('redactSecrets', () => {
  it('redacts Meta LLM keys and Bearer/Basic tokens', () => {
    expect(redactSecrets('key=LLM_abcdef123456')).toBe('key=[REDACTED_KEY]')
    expect(redactSecrets('LLM|1234567890')).toBe('[REDACTED_KEY]')
    expect(redactSecrets('Authorization: Bearer super_secret_token_123')).toBe(
      'Authorization: [REDACTED]'
    )
    expect(redactSecrets('Basic dXNlcjpwYXNz')).toBe('Basic [REDACTED]')
  })

  it('redacts sk- keys and header key-value pairs', () => {
    expect(redactSecrets('using sk-1234567890abcdef')).toBe('using [REDACTED_KEY]')
    expect(redactSecrets('x-api-key: mysecret123')).toBe('x-api-key: [REDACTED]')
    expect(redactSecrets('api_key=mysecret123')).toBe('api_key=[REDACTED]')
  })

  it('returns empty strings unchanged', () => {
    expect(redactSecrets('')).toBe('')
  })
})

describe('redactError', () => {
  it('redacts secrets from Error messages and strings', () => {
    expect(redactError(new Error('Failed with LLM_secret9999'))).toBe(
      'Failed with [REDACTED_KEY]'
    )
    expect(redactError('Bearer abcdef123456')).toBe('Bearer [REDACTED]')
  })
})

describe('redactObject', () => {
  it('redacts newly added sensitive object keys deeply', () => {
    const input = {
      authorization: 'Bearer abc',
      'x-api-key': 'secret',
      apiKey: 'secret',
      api_key: 'secret',
      meta_api_key: 'secret-meta',
      'meta-api-key': 'secret-meta-dash',
      token: 'tok-123',
      access_token: 'acc-123',
      client_secret: 'cli-123',
      cookie: 'session=xyz',
      'set-cookie': 'session=xyz; HttpOnly',
      nested: {
        TOKEN: 'upper-tok',
        note: 'LLM_nestedkey999',
        safe: 'hello'
      },
      list: [{ access_token: 'list-acc', label: 'ok' }]
    }

    const result = redactObject(input)

    expect(result.authorization).toBe('[REDACTED]')
    expect(result['x-api-key']).toBe('[REDACTED]')
    expect(result.apiKey).toBe('[REDACTED]')
    expect(result.api_key).toBe('[REDACTED]')
    expect(result.meta_api_key).toBe('[REDACTED]')
    expect(result['meta-api-key']).toBe('[REDACTED]')
    expect(result.token).toBe('[REDACTED]')
    expect(result.access_token).toBe('[REDACTED]')
    expect(result.client_secret).toBe('[REDACTED]')
    expect(result.cookie).toBe('[REDACTED]')
    expect(result['set-cookie']).toBe('[REDACTED]')
    expect(result.nested.TOKEN).toBe('[REDACTED]')
    expect(result.nested.note).toBe('[REDACTED_KEY]')
    expect(result.nested.safe).toBe('hello')
    expect(result.list[0].access_token).toBe('[REDACTED]')
    expect(result.list[0].label).toBe('ok')
  })

  it('handles circular references and Error instances safely', () => {
    const circular: Record<string, unknown> = { label: 'root' }
    circular.self = circular
    circular.err = new Error('boom with LLM_secret9999')

    const result = redactObject(circular)
    expect(result.label).toBe('root')
    expect(result.self).toBe('[Circular]')
    expect(result.err).toEqual({
      name: 'Error',
      message: 'boom with [REDACTED_KEY]'
    })
  })
})
