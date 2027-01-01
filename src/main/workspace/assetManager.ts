import { createHash, randomUUID } from 'crypto'
import { createReadStream, existsSync } from 'fs'
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'fs/promises'
import path from 'path'
import type { BrowserWindow } from 'electron'
import { z } from 'zod'
import { AssetRefSchema } from '../../shared/ipcSchemas'
import type {
  AssetMetadata,
  AssetRef,
  AssetsUpdatedEvent,
  AssetTextContent,
  IpcErrorCode,
  Modality
} from '../../shared/types'
import { readJsonFile, updateJsonAtomic } from '../storage/atomicJson'
import {
  resolveSafeProjectPath,
  sanitizeFileName,
  toProjectRelativePath,
  validateSubfolderName
} from './pathGuard'
import { DEFAULT_SUBFOLDERS, type ProjectManager } from './projectManager'
import { probeMediaDurationSec } from './mediaDuration'

const AssetsArraySchema = z.array(AssetRefSchema)

export class AssetManagerError extends Error {
  readonly code: IpcErrorCode

  constructor(code: IpcErrorCode, message: string) {
    super(message)
    this.name = 'AssetManagerError'
    this.code = code
  }
}

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/opus',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.pdf': 'application/pdf',
  '.json': 'application/json',
  '.md': 'text/markdown',
  '.markdown': 'text/markdown',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.ts': 'text/plain',
  '.tsx': 'text/plain',
  '.js': 'text/plain',
  '.jsx': 'text/plain',
  '.html': 'text/html',
  '.css': 'text/css'
}

export function inferMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase()
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

export function inferModalityFromMime(mimeType: string, ext = ''): Modality {
  const lowerMime = mimeType.toLowerCase()
  const lowerExt = ext.toLowerCase()
  if (lowerMime.startsWith('image/')) return 'image'
  if (lowerMime.startsWith('video/')) return 'video'
  if (lowerMime.startsWith('audio/')) return 'audio'
  if (lowerMime === 'application/pdf' || lowerExt === '.pdf') return 'pdf'
  if (lowerMime === 'application/json' || lowerExt === '.json') return 'json'
  return 'text'
}

export function buildAssetUrl(projectId: string, assetId: string): string {
  return `muse-asset://${encodeURIComponent(projectId)}/${encodeURIComponent(assetId)}`
}

function sha256Hex(buffer: Buffer | Uint8Array): string {
  return createHash('sha256').update(buffer).digest('hex')
}

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('data', (chunk) => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
    stream.on('error', reject)
  })
}

function makeShortId(): string {
  return randomUUID().replace(/-/g, '').slice(0, 8)
}

function formatFileTimestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
}

function normalizeExtension(ext: string): string {
  const cleaned = ext.trim().replace(/[^a-zA-Z0-9.]/g, '')
  if (!cleaned) return ''
  return cleaned.startsWith('.') ? cleaned.toLowerCase() : `.${cleaned.toLowerCase()}`
}

export interface SaveOutputBinaryInput {
  projectId: string
  subfolder?: string
  extension: string
  data: Buffer | Uint8Array
  filenamePrefix?: string
  /** When true, filenamePrefix is used as the exact base name (no random suffix); deduped with -2, -3. */
  exactName?: boolean
  mimeType?: string
  modality?: Modality
  sourceRunId?: string
  metadata?: AssetMetadata
}

export interface SaveOutputTextInput {
  projectId: string
  subfolder?: string
  extension?: string
  content: string
  filenamePrefix?: string
  exactName?: boolean
  mimeType?: string
  modality?: Modality
  sourceRunId?: string
  metadata?: AssetMetadata
}

export class AssetManager {
  private readonly projectManager: ProjectManager
  private readonly listeners = new Set<(event: AssetsUpdatedEvent) => void>()
  private readonly assetCache = new Map<
    string,
    { indexPath: string; sorted: AssetRef[]; byId: Map<string, AssetRef> }
  >()

  constructor(projectManager: ProjectManager) {
    this.projectManager = projectManager
  }

  private setProjectCache(projectId: string, indexPath: string, assets: AssetRef[]): AssetRef[] {
    const sorted = assets.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    const byId = new Map<string, AssetRef>()
    for (const item of sorted) {
      byId.set(item.id, item)
    }
    this.assetCache.set(projectId, { indexPath, sorted, byId })
    return sorted
  }

  private async ensureProjectCache(
    projectId: string
  ): Promise<{ indexPath: string; sorted: AssetRef[]; byId: Map<string, AssetRef> }> {
    const projectRoot = this.requireProjectRoot(projectId)
    const indexPath = this.getAssetsIndexPath(projectRoot)
    const cached = this.assetCache.get(projectId)
    if (cached && cached.indexPath === indexPath) {
      return cached
    }
    const assets = await readJsonFile<AssetRef[]>(indexPath, [], AssetsArraySchema)
    this.setProjectCache(projectId, indexPath, assets)
    return this.assetCache.get(projectId)!
  }

  onUpdated(listener: (event: AssetsUpdatedEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private emit(event: AssetsUpdatedEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event)
      } catch {
        // Ignore listener errors
      }
    }
  }

  private requireProjectRoot(projectId: string): string {
    const root = this.projectManager.getProjectRoot(projectId)
    if (!root || !existsSync(root)) {
      throw new AssetManagerError('NOT_FOUND', `Project folder not found for id "${projectId}".`)
    }
    return root
  }

  private getAssetsIndexPath(projectRoot: string): string {
    return path.join(projectRoot, '.muse', 'assets.json')
  }

  async listAssets(projectId: string): Promise<AssetRef[]> {
    const entry = await this.ensureProjectCache(projectId)
    return entry.sorted.slice()
  }

  async getAsset(projectId: string, assetId: string): Promise<AssetRef | null> {
    const entry = await this.ensureProjectCache(projectId)
    return entry.byId.get(assetId) ?? null
  }

  async resolveAssetAbsolutePath(
    projectId: string,
    assetId: string
  ): Promise<{ asset: AssetRef; absolutePath: string }> {
    const projectRoot = this.requireProjectRoot(projectId)
    const asset = await this.getAsset(projectId, assetId)
    if (!asset) {
      throw new AssetManagerError('NOT_FOUND', `Asset "${assetId}" not found.`)
    }
    const absolutePath = resolveSafeProjectPath(projectRoot, asset.relativePath)
    if (!existsSync(absolutePath)) {
      throw new AssetManagerError('NOT_FOUND', `Asset file missing on disk: ${asset.relativePath}`)
    }
    return { asset, absolutePath }
  }

  async importDialog(
    projectId: string,
    parentWindow?: BrowserWindow | null
  ): Promise<AssetRef[]> {
    const electron = await import('electron')
    const options = {
      title: 'Import Reference Files',
      properties: ['openFile', 'multiSelections'] as Array<'openFile' | 'multiSelections'>
    }
    const result = parentWindow
      ? await electron.dialog.showOpenDialog(parentWindow, options)
      : await electron.dialog.showOpenDialog(options)

    if (result.canceled || result.filePaths.length === 0) {
      return []
    }
    return this.importPaths(projectId, result.filePaths)
  }

  async importPaths(projectId: string, sourcePaths: string[]): Promise<AssetRef[]> {
    const projectRoot = this.requireProjectRoot(projectId)
    const indexPath = this.getAssetsIndexPath(projectRoot)
    const currentAssets = (await this.ensureProjectCache(projectId)).sorted.slice()
    const imported: AssetRef[] = []

    for (const sourcePath of sourcePaths) {
      const resolvedSrc = path.resolve(sourcePath)
      let fileStat
      try {
        fileStat = await stat(resolvedSrc)
      } catch {
        continue
      }
      if (!fileStat.isFile()) continue

      const hash = await sha256File(resolvedSrc)

      // Check existing references for sha256 deduplication
      const duplicate = currentAssets.find((item) => {
        if (item.kind !== 'reference' || item.sha256 !== hash) return false
        try {
          return existsSync(resolveSafeProjectPath(projectRoot, item.relativePath))
        } catch {
          return false
        }
      })

      if (duplicate) {
        imported.push(duplicate)
        continue
      }

      const ext = normalizeExtension(path.extname(resolvedSrc))
      const base = sanitizeFileName(path.basename(resolvedSrc, path.extname(resolvedSrc)), 'ref')
      const filename = `${base}-${makeShortId()}${ext}`
      const relativePath = `references/${filename}`
      const destPath = resolveSafeProjectPath(projectRoot, relativePath)

      await mkdir(path.dirname(destPath), { recursive: true })
      await copyFile(resolvedSrc, destPath)

      const mimeType = inferMimeType(resolvedSrc)
      const modality = inferModalityFromMime(mimeType, ext)
      const probedDurationSec =
        modality === 'video' || modality === 'audio'
          ? await probeMediaDurationSec(destPath)
          : undefined
      const id = randomUUID()
      const asset: AssetRef = {
        id,
        projectId,
        kind: 'reference',
        modality,
        filename,
        originalName: path.basename(resolvedSrc),
        relativePath,
        mimeType,
        sizeBytes: fileStat.size,
        sha256: hash,
        createdAt: new Date().toISOString(),
        url: buildAssetUrl(projectId, id),
        ...(probedDurationSec !== undefined ? { metadata: { durationSec: probedDurationSec } } : {})
      }

      const updated = await updateJsonAtomic<AssetRef[]>(
        indexPath,
        [],
        (list) => [...list, asset],
        AssetsArraySchema
      )
      this.setProjectCache(projectId, indexPath, updated)
      currentAssets.push(asset)
      imported.push(asset)
    }

    if (imported.length > 0) {
      const assets = await this.listAssets(projectId)
      this.emit({
        projectId,
        reason: 'import',
        assets,
        changedAssetId: imported[imported.length - 1].id
      })
    }

    return imported
  }

  async addTextReference(projectId: string, title: string, content: string): Promise<AssetRef> {
    const projectRoot = this.requireProjectRoot(projectId)
    const indexPath = this.getAssetsIndexPath(projectRoot)
    const buffer = Buffer.from(content, 'utf8')
    const hash = sha256Hex(buffer)
    const base = sanitizeFileName(title, 'note')
    const filename = `${base}-${makeShortId()}.md`
    const relativePath = `references/${filename}`
    const destPath = resolveSafeProjectPath(projectRoot, relativePath)

    await mkdir(path.dirname(destPath), { recursive: true })
    await writeFile(destPath, buffer)

    const id = randomUUID()
    const excerpt = content.trim().slice(0, 200)
    const asset: AssetRef = {
      id,
      projectId,
      kind: 'reference',
      modality: 'text',
      filename,
      originalName: `${title.trim()}.md`,
      relativePath,
      mimeType: 'text/markdown',
      sizeBytes: buffer.byteLength,
      sha256: hash,
      createdAt: new Date().toISOString(),
      url: buildAssetUrl(projectId, id),
      metadata: {
        label: title.trim(),
        excerpt: excerpt || undefined
      }
    }

    const updated = await updateJsonAtomic<AssetRef[]>(
      indexPath,
      [],
      (list) => [...list, asset],
      AssetsArraySchema
    )
    const sorted = this.setProjectCache(projectId, indexPath, updated)

    this.emit({
      projectId,
      reason: 'import',
      assets: sorted,
      changedAssetId: asset.id
    })

    return asset
  }

  async saveOutputBinary(input: SaveOutputBinaryInput): Promise<AssetRef> {
    const projectRoot = this.requireProjectRoot(input.projectId)
    const indexPath = this.getAssetsIndexPath(projectRoot)
    const safeSubfolder = validateSubfolderName(input.subfolder ?? 'images')
    const ext = normalizeExtension(input.extension) || '.bin'
    const prefix = input.filenamePrefix ? sanitizeFileName(input.filenamePrefix, 'out') : formatFileTimestamp()
    let filename = `${prefix}-${makeShortId()}${ext}`
    if (input.exactName && input.filenamePrefix) {
      filename = `${prefix}${ext}`
      for (let n = 2; existsSync(resolveSafeProjectPath(projectRoot, `outputs/${safeSubfolder}/${filename}`)); n++) {
        filename = `${prefix}-${n}${ext}`
      }
    }
    const relativePath = `outputs/${safeSubfolder}/${filename}`
    const destPath = resolveSafeProjectPath(projectRoot, relativePath)

    const buffer = Buffer.isBuffer(input.data) ? input.data : Buffer.from(input.data)
    await mkdir(path.dirname(destPath), { recursive: true })
    await writeFile(destPath, buffer)

    const mimeType = input.mimeType ?? inferMimeType(filename)
    const modality = input.modality ?? inferModalityFromMime(mimeType, ext)
    let metadata = input.metadata
    if ((modality === 'video' || modality === 'audio') && metadata?.durationSec === undefined) {
      const probedDurationSec = await probeMediaDurationSec(destPath)
      if (probedDurationSec !== undefined) {
        metadata = { ...metadata, durationSec: probedDurationSec }
      }
    }
    const id = randomUUID()
    const asset: AssetRef = {
      id,
      projectId: input.projectId,
      kind: 'output',
      modality,
      filename,
      relativePath: toProjectRelativePath(projectRoot, destPath),
      subfolder: safeSubfolder,
      mimeType,
      sizeBytes: buffer.byteLength,
      sha256: sha256Hex(buffer),
      createdAt: new Date().toISOString(),
      sourceRunId: input.sourceRunId,
      url: buildAssetUrl(input.projectId, id),
      metadata
    }

    const updated = await updateJsonAtomic<AssetRef[]>(
      indexPath,
      [],
      (list) => [...list, asset],
      AssetsArraySchema
    )
    const sorted = this.setProjectCache(input.projectId, indexPath, updated)

    this.emit({
      projectId: input.projectId,
      reason: 'output',
      assets: sorted,
      subfolders: await this.listSubfolders(input.projectId),
      changedAssetId: asset.id
    })

    return asset
  }

  async saveOutputText(input: SaveOutputTextInput): Promise<AssetRef> {
    const extension = input.extension ?? (input.modality === 'json' ? '.json' : '.md')
    const mimeType = input.mimeType ?? inferMimeType(`file${normalizeExtension(extension)}`)
    const buffer = Buffer.from(input.content, 'utf8')
    const excerpt = input.content.trim().slice(0, 200)
    return this.saveOutputBinary({
      projectId: input.projectId,
      subfolder: input.subfolder ?? 'text',
      extension,
      data: buffer,
      filenamePrefix: input.filenamePrefix,
      exactName: input.exactName,
      mimeType,
      modality: input.modality ?? inferModalityFromMime(mimeType, extension),
      sourceRunId: input.sourceRunId,
      metadata: {
        ...input.metadata,
        excerpt: input.metadata?.excerpt ?? (excerpt || undefined)
      }
    })
  }

  async promoteOutputToReference(projectId: string, assetId: string): Promise<AssetRef> {
    const projectRoot = this.requireProjectRoot(projectId)
    const { asset: source, absolutePath: sourceAbs } = await this.resolveAssetAbsolutePath(
      projectId,
      assetId
    )
    const indexPath = this.getAssetsIndexPath(projectRoot)

    const currentAssets = await readJsonFile<AssetRef[]>(indexPath, [], AssetsArraySchema)
    const existingPromo = currentAssets.find(
      (item) =>
        item.kind === 'reference' &&
        (item.promotedFromAssetId === source.id || item.sha256 === source.sha256)
    )
    if (existingPromo) {
      return existingPromo
    }

    const ext = normalizeExtension(path.extname(source.filename))
    const base = sanitizeFileName(path.basename(source.filename, path.extname(source.filename)), 'ref')
    const filename = `${base}-ref-${makeShortId()}${ext}`
    const relativePath = `references/${filename}`
    const destPath = resolveSafeProjectPath(projectRoot, relativePath)

    await mkdir(path.dirname(destPath), { recursive: true })
    await copyFile(sourceAbs, destPath)

    const id = randomUUID()
    const promoted: AssetRef = {
      id,
      projectId,
      kind: 'reference',
      modality: source.modality,
      filename,
      originalName: source.originalName ?? source.filename,
      relativePath,
      mimeType: source.mimeType,
      sizeBytes: source.sizeBytes,
      sha256: source.sha256,
      createdAt: new Date().toISOString(),
      promotedFromAssetId: source.id,
      url: buildAssetUrl(projectId, id),
      metadata: source.metadata
    }

    const updated = await updateJsonAtomic<AssetRef[]>(
      indexPath,
      [],
      (list) => [...list, promoted],
      AssetsArraySchema
    )
    const sorted = this.setProjectCache(projectId, indexPath, updated)

    this.emit({
      projectId,
      reason: 'promote',
      assets: sorted,
      changedAssetId: promoted.id
    })

    return promoted
  }

  async listSubfolders(projectId: string): Promise<string[]> {
    const projectRoot = this.requireProjectRoot(projectId)
    const outputsDir = resolveSafeProjectPath(projectRoot, 'outputs')
    await mkdir(outputsDir, { recursive: true })

    const discovered = new Set<string>(DEFAULT_SUBFOLDERS)

    const walk = async (dir: string, prefix: string): Promise<void> => {
      const entries = await readdir(dir, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name
        discovered.add(rel)
        await walk(path.join(dir, entry.name), rel)
      }
    }

    await walk(outputsDir, '')
    return Array.from(discovered).sort((a, b) => a.localeCompare(b))
  }

  async createSubfolder(projectId: string, subfolder: string): Promise<string[]> {
    const projectRoot = this.requireProjectRoot(projectId)
    const safeSubfolder = validateSubfolderName(subfolder)
    const targetDir = resolveSafeProjectPath(projectRoot, `outputs/${safeSubfolder}`)
    await mkdir(targetDir, { recursive: true })

    const subfolders = await this.listSubfolders(projectId)
    this.emit({
      projectId,
      reason: 'subfolder',
      subfolders
    })
    return subfolders
  }

  async deleteSubfolder(projectId: string, subfolder: string): Promise<string[]> {
    const projectRoot = this.requireProjectRoot(projectId)
    const safeSubfolder = validateSubfolderName(subfolder)
    if ((DEFAULT_SUBFOLDERS as readonly string[]).includes(safeSubfolder)) {
      throw new AssetManagerError(
        'VALIDATION_ERROR',
        `Cannot delete default subfolder "${safeSubfolder}".`
      )
    }
    const targetDir = resolveSafeProjectPath(projectRoot, `outputs/${safeSubfolder}`)
    if (!existsSync(targetDir)) {
      return this.listSubfolders(projectId)
    }
    const entries = await readdir(targetDir)
    if (entries.length > 0) {
      throw new AssetManagerError(
        'CONFLICT',
        `Subfolder "${safeSubfolder}" is not empty. Move or delete its files first.`
      )
    }
    await rm(targetDir, { recursive: true, force: true })
    const subfolders = await this.listSubfolders(projectId)
    this.emit({
      projectId,
      reason: 'subfolder',
      subfolders
    })
    return subfolders
  }

  async readTextContent(projectId: string, assetId: string): Promise<AssetTextContent> {
    const { asset, absolutePath } = await this.resolveAssetAbsolutePath(projectId, assetId)
    const content = await readFile(absolutePath, 'utf8')
    return {
      assetId: asset.id,
      filename: asset.filename,
      relativePath: asset.relativePath,
      content,
      mimeType: asset.mimeType
    }
  }

  async revealAsset(projectId: string, assetId: string): Promise<boolean> {
    const { absolutePath } = await this.resolveAssetAbsolutePath(projectId, assetId)
    const electron = await import('electron')
    electron.shell.showItemInFolder(absolutePath)
    return true
  }

  async renameAsset(projectId: string, assetId: string, newName: string): Promise<AssetRef> {
    const projectRoot = this.requireProjectRoot(projectId)
    const indexPath = this.getAssetsIndexPath(projectRoot)
    const { asset, absolutePath } = await this.resolveAssetAbsolutePath(projectId, assetId)

    const trimmed = newName.trim()
    if (!trimmed || /[\\/]/.test(trimmed) || trimmed.includes('..')) {
      throw new AssetManagerError('VALIDATION_ERROR', 'Invalid file name.')
    }
    const originalExt = path.extname(asset.filename)
    const givenExt = path.extname(trimmed)
    const base = sanitizeFileName(givenExt ? trimmed.slice(0, -givenExt.length) : trimmed, '')
    if (!base) {
      throw new AssetManagerError('VALIDATION_ERROR', 'Invalid file name.')
    }
    const ext = givenExt ? normalizeExtension(givenExt) : originalExt
    const filename = `${base}${ext}`

    const newRelativePath = path.posix.join(path.posix.dirname(asset.relativePath), filename)
    const newAbsolute = resolveSafeProjectPath(projectRoot, newRelativePath)
    if (filename === asset.filename) return asset
    const isCaseOnlyRename =
      process.platform === 'win32' && newAbsolute.toLowerCase() === absolutePath.toLowerCase()
    if (!isCaseOnlyRename && existsSync(newAbsolute)) {
      throw new AssetManagerError('CONFLICT', `A file named "${filename}" already exists.`)
    }

    await rename(absolutePath, newAbsolute)
    let renamed: AssetRef = asset
    const updated = await updateJsonAtomic<AssetRef[]>(
      indexPath,
      [],
      (list) =>
        list.map((item) => {
          if (item.id !== assetId) return item
          renamed = { ...item, filename, relativePath: newRelativePath }
          return renamed
        }),
      AssetsArraySchema
    )
    const sorted = this.setProjectCache(projectId, indexPath, updated)

    this.emit({
      projectId,
      reason: 'refresh',
      assets: sorted,
      changedAssetId: assetId
    })
    return renamed
  }

  async deleteAsset(projectId: string, assetId: string): Promise<boolean> {
    const projectRoot = this.requireProjectRoot(projectId)
    const indexPath = this.getAssetsIndexPath(projectRoot)
    const asset = await this.getAsset(projectId, assetId)
    if (!asset) return false

    const absolutePath = resolveSafeProjectPath(projectRoot, asset.relativePath)
    await rm(absolutePath, { force: true })

    const updated = await updateJsonAtomic<AssetRef[]>(
      indexPath,
      [],
      (list) => list.filter((item) => item.id !== assetId),
      AssetsArraySchema
    )
    const sorted = this.setProjectCache(projectId, indexPath, updated)

    this.emit({
      projectId,
      reason: 'delete',
      assets: sorted,
      changedAssetId: assetId
    })

    return true
  }
}
