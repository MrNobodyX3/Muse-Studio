import { createReadStream } from 'fs'
import { stat } from 'fs/promises'
import { Readable } from 'stream'
import { protocol } from 'electron'
import type { AssetManager } from '../workspace/assetManager'

export const ASSET_PROTOCOL_SCHEME = 'muse-asset'

/**
 * Must be called BEFORE `app.whenReady()`.
 */
export function registerAssetSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: ASSET_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true
      }
    }
  ])
}

function parseRangeHeader(
  rangeHeader: string,
  totalSize: number
): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
  if (!match) return null

  const startStr = match[1]
  const endStr = match[2]
  if (!startStr && !endStr) return null

  let start: number
  let end: number

  if (!startStr) {
    const suffixLength = Number.parseInt(endStr, 10)
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null
    start = Math.max(0, totalSize - suffixLength)
    end = totalSize - 1
  } else {
    start = Number.parseInt(startStr, 10)
    end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start ||
    start >= totalSize
  ) {
    return null
  }

  return {
    start,
    end: Math.min(end, totalSize - 1)
  }
}

/**
 * Registers the `muse-asset://<projectId>/<assetId>` protocol handler.
 * Must be called AFTER `app.whenReady()`.
 *
 * Enforces path containment via `AssetManager.resolveAssetAbsolutePath` and supports
 * HTTP byte-range requests (206 Partial Content) for smooth video/audio seeking.
 */
export function registerAssetProtocolHandler(assetManager: AssetManager): void {
  protocol.handle(ASSET_PROTOCOL_SCHEME, async (request) => {
    try {
      const parsed = new URL(request.url)
      const projectId = decodeURIComponent(parsed.hostname)
      const assetId = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))

      if (!projectId || !assetId || assetId.includes('/')) {
        return new Response('Invalid asset URL', { status: 400 })
      }

      const { asset, absolutePath } = await assetManager.resolveAssetAbsolutePath(
        projectId,
        assetId
      )
      const fileStat = await stat(absolutePath)
      const totalSize = fileStat.size
      const contentType = asset.mimeType || 'application/octet-stream'
      const normalizedMime = contentType.toLowerCase().split(';')[0].trim()
      const baseHeaders: Record<string, string> = {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*'
      }
      if (normalizedMime === 'text/html' || normalizedMime === 'image/svg+xml') {
        baseHeaders['Content-Security-Policy'] = 'sandbox'
      }

      const rangeHeader = request.headers.get('range')
      if (rangeHeader) {
        const range = parseRangeHeader(rangeHeader, totalSize)
        if (!range) {
          return new Response(null, {
            status: 416,
            headers: {
              'Content-Range': `bytes */${totalSize}`
            }
          })
        }

        const chunkSize = range.end - range.start + 1
        const nodeStream = createReadStream(absolutePath, {
          start: range.start,
          end: range.end
        })
        const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>

        return new Response(webStream, {
          status: 206,
          headers: {
            ...baseHeaders,
            'Content-Length': String(chunkSize),
            'Content-Range': `bytes ${range.start}-${range.end}/${totalSize}`
          }
        })
      }

      const nodeStream = createReadStream(absolutePath)
      const webStream = Readable.toWeb(nodeStream) as ReadableStream<Uint8Array>

      return new Response(webStream, {
        status: 200,
        headers: {
          ...baseHeaders,
          'Content-Length': String(totalSize)
        }
      })
    } catch {
      return new Response('Asset not found', { status: 404 })
    }
  })
}
