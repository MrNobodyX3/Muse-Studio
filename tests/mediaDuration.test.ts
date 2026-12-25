import { mkdtemp, rm, writeFile } from 'fs/promises'
import os from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { probeMediaDurationSec } from '../src/main/workspace/mediaDuration'

function makeBox(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + payload.length, 0)
  header.write(type, 4, 4, 'ascii')
  return Buffer.concat([header, payload])
}

function makeMvhdV0(timescale: number, duration: number): Buffer {
  const payload = Buffer.alloc(100)
  payload.writeUInt8(0, 0) // version 0
  payload.writeUInt32BE(timescale, 12)
  payload.writeUInt32BE(duration, 16)
  return makeBox('mvhd', payload)
}

function makeMvhdV1(timescale: number, duration: bigint): Buffer {
  const payload = Buffer.alloc(112)
  payload.writeUInt8(1, 0) // version 1
  payload.writeUInt32BE(timescale, 20)
  payload.writeBigUInt64BE(duration, 24)
  return makeBox('mvhd', payload)
}

function makeSyntheticWav(byteRate: number, dataBytes: number): Buffer {
  const fmtPayload = Buffer.alloc(16)
  fmtPayload.writeUInt16LE(1, 0) // PCM
  fmtPayload.writeUInt16LE(2, 2) // channels
  fmtPayload.writeUInt32LE(44100, 4) // sample rate
  fmtPayload.writeUInt32LE(byteRate, 8)
  fmtPayload.writeUInt16LE(4, 12) // block align
  fmtPayload.writeUInt16LE(16, 14) // bits per sample

  const fmtHeader = Buffer.alloc(8)
  fmtHeader.write('fmt ', 0, 4, 'ascii')
  fmtHeader.writeUInt32LE(fmtPayload.length, 4)

  const dataPayload = Buffer.alloc(dataBytes)
  const dataHeader = Buffer.alloc(8)
  dataHeader.write('data', 0, 4, 'ascii')
  dataHeader.writeUInt32LE(dataPayload.length, 4)

  const riffPayload = Buffer.concat([
    Buffer.from('WAVE', 'ascii'),
    fmtHeader,
    fmtPayload,
    dataHeader,
    dataPayload
  ])

  const riffHeader = Buffer.alloc(8)
  riffHeader.write('RIFF', 0, 4, 'ascii')
  riffHeader.writeUInt32LE(riffPayload.length, 4)

  return Buffer.concat([riffHeader, riffPayload])
}

describe('probeMediaDurationSec', () => {
  let tmpDir: string

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), 'muse-media-dur-'))
  })

  afterEach(async () => {
    await rm(tmpDir, { recursive: true, force: true })
  })

  it('probes synthetic MP4 with mvhd version 0', async () => {
    const ftyp = makeBox('ftyp', Buffer.from('isom\x00\x00\x02\x00', 'binary'))
    const moov = makeBox('moov', makeMvhdV0(1000, 5250))
    const filePath = path.join(tmpDir, 'v0.mp4')
    await writeFile(filePath, Buffer.concat([ftyp, moov]))

    expect(await probeMediaDurationSec(filePath)).toBe(5.25)
  })

  it('probes synthetic MP4 with mvhd version 1', async () => {
    const ftyp = makeBox('ftyp', Buffer.from('isom\x00\x00\x02\x00', 'binary'))
    const moov = makeBox('moov', makeMvhdV1(48000, 480000n))
    const filePath = path.join(tmpDir, 'v1.mov')
    await writeFile(filePath, Buffer.concat([ftyp, moov]))

    expect(await probeMediaDurationSec(filePath)).toBe(10)
  })

  it('probes synthetic MP4 with moov box at the end after mdat', async () => {
    const ftyp = makeBox('ftyp', Buffer.from('isom\x00\x00\x02\x00', 'binary'))
    const mdat = makeBox('mdat', Buffer.alloc(64 * 1024, 0xaa))
    const moov = makeBox('moov', makeMvhdV0(90000, 720000))
    const filePath = path.join(tmpDir, 'moov-end.mp4')
    await writeFile(filePath, Buffer.concat([ftyp, mdat, moov]))

    expect(await probeMediaDurationSec(filePath)).toBe(8)
  })

  it('probes synthetic WAV file duration', async () => {
    const byteRate = 44100 * 2 * 2 // 176400 bytes/sec
    const wav = makeSyntheticWav(byteRate, Math.round(byteRate * 3.5))
    const filePath = path.join(tmpDir, 'tone.wav')
    await writeFile(filePath, wav)

    expect(await probeMediaDurationSec(filePath)).toBe(3.5)
  })

  it('returns undefined cleanly for unsupported, missing, or malformed files', async () => {
    const txtPath = path.join(tmpDir, 'notes.txt')
    await writeFile(txtPath, 'hello world', 'utf8')
    expect(await probeMediaDurationSec(txtPath)).toBeUndefined()

    const badMp4 = path.join(tmpDir, 'bad.mp4')
    await writeFile(badMp4, 'not an mp4', 'utf8')
    expect(await probeMediaDurationSec(badMp4)).toBeUndefined()

    const badWav = path.join(tmpDir, 'bad.wav')
    await writeFile(badWav, 'RIFF\x00\x00\x00\x00NOPE', 'binary')
    expect(await probeMediaDurationSec(badWav)).toBeUndefined()

    expect(await probeMediaDurationSec(path.join(tmpDir, 'missing.mp4'))).toBeUndefined()
  })
})
