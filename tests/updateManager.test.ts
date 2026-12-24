import { mkdtemp, readFile, rm } from 'fs/promises'
import os from 'os'
import { join } from 'path'
import { describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '@shared/types'
import {
  compareSemver,
  isAllowedGitHubDownloadUrl,
  normalizeVersion,
  selectWindowsReleaseAsset,
  UpdateManager
} from '../src/main/updates/updateManager'

function createChunkedResponse(chunks: Uint8Array[], headers: Record<string, string> = {}): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk)
      }
      controller.close()
    }
  })

  return new Response(stream, {
    status: 200,
    headers
  })
}

describe('updateManager pure helpers', () => {
  it('normalizes version strings with leading v', () => {
    expect(normalizeVersion('v1.2.3')).toBe('1.2.3')
    expect(normalizeVersion('  V2.0.0-beta.1  ')).toBe('2.0.0-beta.1')
  })

  it('compares semver correctly including leading v, multi-digit minors, and prereleases', () => {
    expect(compareSemver('1.0.0', '1.0.1')).toBe(-1)
    expect(compareSemver('1.0.1', '1.0.0')).toBe(1)
    expect(compareSemver('v1.2.0', '1.10.0')).toBe(-1)
    expect(compareSemver('1.10.0', 'v1.2.0')).toBe(1)
    expect(compareSemver('v1.0.0', '1.0.0')).toBe(0)

    expect(compareSemver('1.0.0-alpha.1', '1.0.0')).toBe(-1)
    expect(compareSemver('1.0.0', '1.0.0-alpha.1')).toBe(1)
    expect(compareSemver('1.0.0-alpha.1', '1.0.0-alpha.2')).toBe(-1)
    expect(compareSemver('1.0.0-alpha.2', '1.0.0-alpha.10')).toBe(-1)
    expect(compareSemver('1.0.0-alpha.1', '1.0.0-beta.1')).toBe(-1)
    expect(compareSemver('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1)
  })

  it('selects the preferred Windows .exe asset', () => {
    const setup = { name: 'Muse Studio Setup 1.1.0.exe', browser_download_url: 'https://github.com/a/setup.exe', size: 100 }
    const portable = { name: 'Muse Studio Portable 1.1.0.exe', browser_download_url: 'https://github.com/a/portable.exe', size: 90 }
    const plain = { name: 'MuseStudio.exe', browser_download_url: 'https://github.com/a/plain.exe', size: 80 }
    const mac = { name: 'MuseStudio.dmg', browser_download_url: 'https://github.com/a/app.dmg', size: 70 }

    expect(selectWindowsReleaseAsset([mac, plain, portable, setup])).toEqual(setup)
    expect(selectWindowsReleaseAsset([mac, plain, portable])).toEqual(portable)
    expect(selectWindowsReleaseAsset([mac, plain])).toEqual(plain)
    expect(selectWindowsReleaseAsset([mac])).toBeNull()
    expect(selectWindowsReleaseAsset([])).toBeNull()
  })

  it('validates allowed GitHub HTTPS download URLs strictly', () => {
    expect(
      isAllowedGitHubDownloadUrl('https://github.com/MrNobodyX3/Muse-Studio/releases/download/v1.1.0/Muse-Setup.exe')
    ).toBe(true)
    expect(
      isAllowedGitHubDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset/123')
    ).toBe(true)
    expect(isAllowedGitHubDownloadUrl('https://release-assets.githubusercontent.com/foo.exe')).toBe(true)

    expect(isAllowedGitHubDownloadUrl('http://github.com/MrNobodyX3/Muse-Studio/releases/download/v1.1.0/app.exe')).toBe(false)
    expect(isAllowedGitHubDownloadUrl('https://evil.com/github.com/app.exe')).toBe(false)
    expect(isAllowedGitHubDownloadUrl('https://notgithubusercontent.com/app.exe')).toBe(false)
    expect(isAllowedGitHubDownloadUrl('file:///C:/temp/app.exe')).toBe(false)
    expect(isAllowedGitHubDownloadUrl('not-a-url')).toBe(false)
  })
})

describe('UpdateManager', () => {
  it('detects a newer release and sets installer mode when packaged', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v1.2.0',
          name: 'Muse Studio v1.2.0',
          body: 'Bug fixes and improvements',
          html_url: 'https://github.com/MrNobodyX3/Muse-Studio/releases/tag/v1.2.0',
          published_at: '2026-12-24T00:00:00Z',
          assets: [
            {
              name: 'Muse-Studio-Setup-1.2.0.exe',
              browser_download_url:
                'https://github.com/MrNobodyX3/Muse-Studio/releases/download/v1.2.0/Muse-Studio-Setup-1.2.0.exe',
              size: 12345
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )

    const manager = new UpdateManager({
      currentVersion: '1.0.0',
      isPackaged: true,
      fetchFn
    })

    const status = await manager.checkForUpdates()
    expect(status.state).toBe('available')
    expect(status.currentVersion).toBe('1.0.0')
    expect(status.latestVersion).toBe('1.2.0')
    expect(status.releaseName).toBe('Muse Studio v1.2.0')
    expect(status.releaseNotes).toBe('Bug fixes and improvements')
    expect(status.assetName).toBe('Muse-Studio-Setup-1.2.0.exe')
    expect(status.assetSize).toBe(12345)
    expect(status.updateMode).toBe('installer')
    expect(status.error).toBeNull()
    expect(status.checkedAt).not.toBeNull()

    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url, init] = fetchFn.mock.calls[0]
    expect(url).toBe('https://api.github.com/repos/MrNobodyX3/Muse-Studio/releases/latest')
    const headers = init?.headers as Record<string, string>
    expect(headers['User-Agent']).toBe('MuseStudio/1.0.0')
    expect(headers['Accept']).toBe('application/vnd.github+json')
    expect(headers['Authorization']).toBeUndefined()
    manager.dispose()
  })

  it('reports up_to_date when remote version matches current version', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          tag_name: 'v1.0.0',
          name: 'Muse Studio v1.0.0',
          html_url: 'https://github.com/MrNobodyX3/Muse-Studio/releases/tag/v1.0.0',
          assets: []
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    )

    const manager = new UpdateManager({
      currentVersion: '1.0.0',
      isPackaged: true,
      fetchFn
    })

    const status = await manager.checkForUpdates()
    expect(status.state).toBe('up_to_date')
    expect(status.latestVersion).toBe('1.0.0')
    expect(status.error).toBeNull()
    manager.dispose()
  })

  it('treats HTTP 404 (no releases yet) gracefully as up_to_date', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 })
    )

    const manager = new UpdateManager({
      currentVersion: '1.0.0',
      isPackaged: true,
      fetchFn
    })

    const status = await manager.checkForUpdates()
    expect(status.state).toBe('up_to_date')
    expect(status.latestVersion).toBe('1.0.0')
    expect(status.error).toBeNull()
    manager.dispose()
  })

  it('streams installer download progress, writes file, spawns installer detached, and quits app', async () => {
    const tempDir = await mkdtemp(join(os.tmpdir(), 'muse-update-test-'))
    const payloadA = Buffer.from('Hello ')
    const payloadB = Buffer.from('Muse Update!')
    const totalSize = payloadA.length + payloadB.length

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            tag_name: 'v1.1.0',
            name: 'v1.1.0',
            html_url: 'https://github.com/MrNobodyX3/Muse-Studio/releases/tag/v1.1.0',
            assets: [
              {
                name: 'Muse Studio Setup 1.1.0.exe',
                browser_download_url:
                  'https://github.com/MrNobodyX3/Muse-Studio/releases/download/v1.1.0/Muse.Studio.Setup.1.1.0.exe',
                size: totalSize
              }
            ]
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        createChunkedResponse([payloadA, payloadB], { 'content-length': String(totalSize) })
      )

    const unref = vi.fn()
    const spawnFn = vi.fn().mockReturnValue({ unref }) as unknown as typeof import('child_process').spawn
    const quitFn = vi.fn()

    const manager = new UpdateManager({
      currentVersion: '1.0.0',
      isPackaged: true,
      tempDir,
      fetchFn,
      spawnFn,
      quitFn
    })

    const events: UpdateStatus[] = []
    manager.onStatus((s) => events.push(s))

    try {
      await manager.checkForUpdates()
      const finalStatus = await manager.downloadAndInstall()

      expect(finalStatus.state).toBe('installing')
      expect(finalStatus.progressPercent).toBe(100)
      expect(spawnFn).toHaveBeenCalledTimes(1)
      const [spawnPath, spawnArgs, spawnOpts] = (spawnFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0]
      expect(spawnPath).toBe(join(tempDir, 'Muse_Studio_Setup_1.1.0.exe'))
      expect(spawnArgs).toEqual([])
      expect(spawnOpts).toEqual({ detached: true, stdio: 'ignore' })
      expect(unref).toHaveBeenCalledTimes(1)
      expect(quitFn).toHaveBeenCalledTimes(1)

      const written = await readFile(spawnPath, 'utf8')
      expect(written).toBe('Hello Muse Update!')

      const downloadPercents = events
        .filter((e) => e.state === 'downloading' && e.progressPercent !== null)
        .map((e) => e.progressPercent)
      expect(downloadPercents).toContain(0)
      expect(downloadPercents[downloadPercents.length - 1]).toBe(100)
    } finally {
      manager.dispose()
      await rm(tempDir, { recursive: true, force: true })
    }
  })
})
