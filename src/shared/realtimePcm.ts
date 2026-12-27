export const DEFAULT_REALTIME_SAMPLE_RATE = 24000
export const DEFAULT_CHUNK_DURATION_MS = 100

/**
 * Formats a PCM16 MIME type string with sample rate.
 */
export function formatPcmMimeType(sampleRate: number): string {
  const safeRate = Number.isFinite(sampleRate) && sampleRate > 0 ? Math.round(sampleRate) : DEFAULT_REALTIME_SAMPLE_RATE
  return `audio/pcm;rate=${safeRate}`
}

/**
 * Parses the sample rate from a PCM MIME type such as "audio/pcm;rate=24000" or "audio/pcm".
 * Returns `fallbackRate` if no valid rate parameter is present.
 */
export function parsePcmMimeSampleRate(
  mimeType?: string,
  fallbackRate: number = DEFAULT_REALTIME_SAMPLE_RATE
): number {
  if (!mimeType) {
    return fallbackRate
  }
  const match = /(?:^|;|\s)rate\s*=\s*"?(\d+(?:\.\d+)?)"?/i.exec(mimeType)
  if (!match) {
    return fallbackRate
  }
  const parsed = Number(match[1])
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallbackRate
  }
  return Math.round(parsed)
}

/**
 * Linearly resamples mono Float32 audio from `inputSampleRate` to `outputSampleRate`.
 */
export function resampleFloat32(
  input: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number
): Float32Array {
  if (
    input.length === 0 ||
    !Number.isFinite(inputSampleRate) ||
    !Number.isFinite(outputSampleRate) ||
    inputSampleRate <= 0 ||
    outputSampleRate <= 0 ||
    inputSampleRate === outputSampleRate
  ) {
    return input
  }

  const ratio = inputSampleRate / outputSampleRate
  const outputLength = Math.max(1, Math.round(input.length / ratio))
  const output = new Float32Array(outputLength)
  const maxIndex = input.length - 1

  for (let i = 0; i < outputLength; i++) {
    const pos = i * ratio
    const idx = Math.floor(pos)
    const frac = pos - idx
    const s0 = input[Math.min(idx, maxIndex)]
    const s1 = input[Math.min(idx + 1, maxIndex)]
    output[i] = s0 + (s1 - s0) * frac
  }

  return output
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    return ''
  }
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000
    let binary = ''
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize)
      binary += String.fromCharCode(...slice)
    }
    return btoa(binary)
  }
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
}

function base64ToUint8(base64: string): Uint8Array {
  const trimmed = base64.trim()
  if (!trimmed) {
    return new Uint8Array(0)
  }
  if (typeof atob === 'function') {
    const binary = atob(trimmed)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  }
  return new Uint8Array(Buffer.from(trimmed, 'base64'))
}

/**
 * Converts mono Float32 samples [-1, 1] into base64-encoded little-endian signed 16-bit PCM.
 */
export function float32ToPcm16Base64(samples: Float32Array): string {
  if (samples.length === 0) {
    return ''
  }
  const buffer = new ArrayBuffer(samples.length * 2)
  const view = new DataView(buffer)
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]))
    const int16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff)
    view.setInt16(i * 2, Math.max(-32768, Math.min(32767, int16)), true)
  }
  return uint8ToBase64(new Uint8Array(buffer))
}

/**
 * Decodes base64-encoded little-endian signed 16-bit PCM into mono Float32 samples [-1, 1].
 */
export function pcm16Base64ToFloat32(base64: string): Float32Array {
  const bytes = base64ToUint8(base64)
  const sampleCount = Math.floor(bytes.byteLength / 2)
  if (sampleCount === 0) {
    return new Float32Array(0)
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const output = new Float32Array(sampleCount)
  for (let i = 0; i < sampleCount; i++) {
    const int16 = view.getInt16(i * 2, true)
    output[i] = int16 < 0 ? int16 / 0x8000 : int16 / 0x7fff
  }
  return output
}
