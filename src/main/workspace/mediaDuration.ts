import { open } from 'fs/promises'
import path from 'path'

const ISO_BMFF_EXTS = new Set(['.mp4', '.mov', '.m4v', '.m4a'])
const WAV_EXTS = new Set(['.wav'])
const MAX_MOOV_BYTES = 16 * 1024 * 1024

function roundDuration(seconds: number): number | undefined {
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined
  return Math.round(seconds * 100) / 100
}

function parseMvhdDuration(moovBuffer: Buffer): number | undefined {
  let offset = 0
  while (offset + 8 <= moovBuffer.length) {
    let boxSize = moovBuffer.readUInt32BE(offset)
    const boxType = moovBuffer.toString('ascii', offset + 4, offset + 8)
    let headerSize = 8

    if (boxSize === 1) {
      if (offset + 16 > moovBuffer.length) return undefined
      const extended = moovBuffer.readBigUInt64BE(offset + 8)
      if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return undefined
      boxSize = Number(extended)
      headerSize = 16
    } else if (boxSize === 0) {
      boxSize = moovBuffer.length - offset
    }

    if (boxSize < headerSize || offset + boxSize > moovBuffer.length) {
      return undefined
    }

    if (boxType === 'mvhd') {
      const payloadStart = offset + headerSize
      const payloadEnd = offset + boxSize
      if (payloadEnd - payloadStart < 20) return undefined

      const version = moovBuffer.readUInt8(payloadStart)
      if (version === 0) {
        if (payloadEnd - payloadStart < 20) return undefined
        const timescale = moovBuffer.readUInt32BE(payloadStart + 12)
        const duration = moovBuffer.readUInt32BE(payloadStart + 16)
        if (timescale === 0) return undefined
        return roundDuration(duration / timescale)
      }
      if (version === 1) {
        if (payloadEnd - payloadStart < 32) return undefined
        const timescale = moovBuffer.readUInt32BE(payloadStart + 20)
        const duration = moovBuffer.readBigUInt64BE(payloadStart + 24)
        if (timescale === 0) return undefined
        return roundDuration(Number(duration) / timescale)
      }
      return undefined
    }

    offset += boxSize
  }
  return undefined
}

async function probeIsoBmffDuration(filePath: string): Promise<number | undefined> {
  let fh
  try {
    fh = await open(filePath, 'r')
    const { size: fileSize } = await fh.stat()
    const headerBuf = Buffer.alloc(16)
    let offset = 0

    while (offset + 8 <= fileSize) {
      const { bytesRead } = await fh.read(headerBuf, 0, 16, offset)
      if (bytesRead < 8) return undefined

      let boxSize = headerBuf.readUInt32BE(0)
      const boxType = headerBuf.toString('ascii', 4, 8)
      let headerSize = 8

      if (boxSize === 1) {
        if (bytesRead < 16) return undefined
        const extended = headerBuf.readBigUInt64BE(8)
        if (extended > BigInt(Number.MAX_SAFE_INTEGER)) return undefined
        boxSize = Number(extended)
        headerSize = 16
      } else if (boxSize === 0) {
        boxSize = fileSize - offset
      }

      if (boxSize < headerSize || offset + boxSize > fileSize) {
        return undefined
      }

      if (boxType === 'moov') {
        const payloadSize = boxSize - headerSize
        if (payloadSize <= 0 || payloadSize > MAX_MOOV_BYTES) {
          return undefined
        }
        const moovBuf = Buffer.alloc(payloadSize)
        const res = await fh.read(moovBuf, 0, payloadSize, offset + headerSize)
        if (res.bytesRead < payloadSize) return undefined
        return parseMvhdDuration(moovBuf)
      }

      offset += boxSize
    }
    return undefined
  } catch {
    return undefined
  } finally {
    await fh?.close().catch(() => undefined)
  }
}

async function probeWavDuration(filePath: string): Promise<number | undefined> {
  let fh
  try {
    fh = await open(filePath, 'r')
    const { size: fileSize } = await fh.stat()
    if (fileSize < 12) return undefined

    const riffHeader = Buffer.alloc(12)
    const headerRes = await fh.read(riffHeader, 0, 12, 0)
    if (headerRes.bytesRead < 12) return undefined
    if (riffHeader.toString('ascii', 0, 4) !== 'RIFF') return undefined
    if (riffHeader.toString('ascii', 8, 12) !== 'WAVE') return undefined

    let offset = 12
    let byteRate = 0
    let dataSize = 0
    const chunkHeader = Buffer.alloc(8)

    while (offset + 8 <= fileSize) {
      const { bytesRead } = await fh.read(chunkHeader, 0, 8, offset)
      if (bytesRead < 8) break

      const chunkId = chunkHeader.toString('ascii', 0, 4)
      const chunkSize = chunkHeader.readUInt32LE(4)
      const payloadOffset = offset + 8

      if (chunkId === 'fmt ' && chunkSize >= 12 && payloadOffset + 12 <= fileSize) {
        const fmtBuf = Buffer.alloc(12)
        const fmtRes = await fh.read(fmtBuf, 0, 12, payloadOffset)
        if (fmtRes.bytesRead >= 12) {
          byteRate = fmtBuf.readUInt32LE(8)
        }
      } else if (chunkId === 'data') {
        dataSize = Math.min(chunkSize, fileSize - payloadOffset)
      }

      if (byteRate > 0 && dataSize > 0) {
        return roundDuration(dataSize / byteRate)
      }

      // Chunks are padded to even byte boundaries
      const paddedSize = chunkSize + (chunkSize % 2)
      offset = payloadOffset + paddedSize
    }

    return byteRate > 0 && dataSize > 0 ? roundDuration(dataSize / byteRate) : undefined
  } catch {
    return undefined
  } finally {
    await fh?.close().catch(() => undefined)
  }
}

/**
 * Probes a local media file's duration in seconds using header parsing (zero external deps).
 * Supports ISO BMFF (`.mp4`, `.mov`, `.m4v`, `.m4a`) and `.wav`.
 * Returns `undefined` for unsupported formats or malformed files without throwing.
 */
export async function probeMediaDurationSec(filePath: string): Promise<number | undefined> {
  if (!filePath || typeof filePath !== 'string') return undefined
  const ext = path.extname(filePath).toLowerCase()
  if (ISO_BMFF_EXTS.has(ext)) {
    return probeIsoBmffDuration(filePath)
  }
  if (WAV_EXTS.has(ext)) {
    return probeWavDuration(filePath)
  }
  return undefined
}
