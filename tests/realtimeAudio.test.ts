import { describe, expect, it } from 'vitest'
import {
  DEFAULT_REALTIME_SAMPLE_RATE,
  float32ToPcm16Base64,
  formatPcmMimeType,
  parsePcmMimeSampleRate,
  pcm16Base64ToFloat32,
  resampleFloat32
} from '../src/shared/realtimePcm'

describe('realtimeAudio PCM16 <-> base64 helpers', () => {
  it('handles empty inputs cleanly', () => {
    expect(float32ToPcm16Base64(new Float32Array(0))).toBe('')
    expect(pcm16Base64ToFloat32('')).toEqual(new Float32Array(0))
    expect(pcm16Base64ToFloat32('   ')).toEqual(new Float32Array(0))
  })

  it('round-trips boundary and clamped Float32 samples via little-endian PCM16 base64', () => {
    const input = new Float32Array([-1.5, -1, -0.5, 0, 0.5, 1, 1.5])
    const base64 = float32ToPcm16Base64(input)

    // Verify little-endian 16-bit signed PCM encoding
    const raw = Buffer.from(base64, 'base64')
    expect(raw.byteLength).toBe(input.length * 2)
    expect(raw.readInt16LE(0)).toBe(-32768)
    expect(raw.readInt16LE(2)).toBe(-32768)
    expect(raw.readInt16LE(6)).toBe(0)
    expect(raw.readInt16LE(10)).toBe(32767)
    expect(raw.readInt16LE(12)).toBe(32767)

    const decoded = pcm16Base64ToFloat32(base64)
    expect(decoded.length).toBe(input.length)
    expect(decoded[0]).toBeCloseTo(-1, 4)
    expect(decoded[1]).toBeCloseTo(-1, 4)
    expect(decoded[2]).toBeCloseTo(-0.5, 4)
    expect(decoded[3]).toBeCloseTo(0, 5)
    expect(decoded[4]).toBeCloseTo(0.5, 4)
    expect(decoded[5]).toBeCloseTo(1, 4)
    expect(decoded[6]).toBeCloseTo(1, 4)
  })

  it('round-trips a multi-sample sine wave within 16-bit quantization tolerance', () => {
    const samples = new Float32Array(240)
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / 24000) * 0.8
    }

    const base64 = float32ToPcm16Base64(samples)
    const decoded = pcm16Base64ToFloat32(base64)

    expect(decoded.length).toBe(samples.length)
    for (let i = 0; i < samples.length; i++) {
      expect(Math.abs(decoded[i] - samples[i])).toBeLessThan(1e-4)
    }
  })

  it('ignores trailing odd byte when decoding base64 PCM16', () => {
    const oddBytes = Buffer.from([0x00, 0x00, 0xff, 0x7f, 0xab])
    const decoded = pcm16Base64ToFloat32(oddBytes.toString('base64'))
    expect(decoded.length).toBe(2)
    expect(decoded[0]).toBe(0)
    expect(decoded[1]).toBeCloseTo(1, 4)
  })
})

describe('realtimeAudio resampling', () => {
  it('returns input unchanged for matching rates or empty input', () => {
    const empty = new Float32Array(0)
    expect(resampleFloat32(empty, 48000, 24000)).toBe(empty)

    const same = new Float32Array([0.1, 0.2, 0.3])
    expect(resampleFloat32(same, 24000, 24000)).toBe(same)
  })

  it('downsamples 48kHz to 24kHz (2:1 ratio)', () => {
    const input = new Float32Array([0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7])
    const output = resampleFloat32(input, 48000, 24000)

    expect(output.length).toBe(4)
    expect(output[0]).toBeCloseTo(0, 5)
    expect(output[1]).toBeCloseTo(0.2, 5)
    expect(output[2]).toBeCloseTo(0.4, 5)
    expect(output[3]).toBeCloseTo(0.6, 5)
  })

  it('downsamples 44.1kHz to 16kHz and preserves DC level', () => {
    const input = new Float32Array(441).fill(0.25)
    const output = resampleFloat32(input, 44100, 16000)

    expect(output.length).toBe(160)
    for (let i = 0; i < output.length; i++) {
      expect(output[i]).toBeCloseTo(0.25, 5)
    }
  })

  it('upsamples 16kHz to 24kHz via linear interpolation', () => {
    const input = new Float32Array([0, 0.3, 0.6, 0.9])
    const output = resampleFloat32(input, 16000, 24000)

    expect(output.length).toBe(6)
    expect(output[0]).toBeCloseTo(0, 5)
    expect(output[1]).toBeCloseTo(0.2, 5)
    expect(output[2]).toBeCloseTo(0.4, 5)
    expect(output[3]).toBeCloseTo(0.6, 5)
  })
})

describe('realtimeAudio MIME rate parsing and formatting', () => {
  it('parses valid rate parameters from MIME types', () => {
    expect(parsePcmMimeSampleRate('audio/pcm;rate=24000')).toBe(24000)
    expect(parsePcmMimeSampleRate('audio/pcm; rate=16000')).toBe(16000)
    expect(parsePcmMimeSampleRate('audio/L16; RATE="48000"; channels=1')).toBe(48000)
  })

  it('falls back when rate is missing or invalid', () => {
    expect(parsePcmMimeSampleRate('audio/pcm')).toBe(DEFAULT_REALTIME_SAMPLE_RATE)
    expect(parsePcmMimeSampleRate(undefined, 16000)).toBe(16000)
    expect(parsePcmMimeSampleRate('audio/pcm;rate=0', 16000)).toBe(16000)
    expect(parsePcmMimeSampleRate('audio/pcm;rate=invalid', 16000)).toBe(16000)
  })

  it('formats PCM MIME type strings', () => {
    expect(formatPcmMimeType(24000)).toBe('audio/pcm;rate=24000')
    expect(formatPcmMimeType(16000)).toBe('audio/pcm;rate=16000')
  })
})
