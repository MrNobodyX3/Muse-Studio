import { randomUUID } from 'crypto'
import { existsSync } from 'fs'
import { mkdir, readdir, stat } from 'fs/promises'
import path from 'path'
import type { BrowserWindow } from 'electron'
import { ProjectMetadataSchema } from '../../shared/ipcSchemas'
import type {
  DefaultSubfolder,
  IpcErrorCode,
  ProjectMetadata,
  ProjectsChangedEvent,
  ProjectSummary,
  WorkspaceProjectItem,
  WorkspaceProjectsState
} from '../../shared/types'
import { readJsonFile, writeJsonAtomic } from '../storage/atomicJson'
import type { SettingsStore } from '../storage/settingsStore'
import {
  isWindowsReservedName,
  PathGuardError,
  resolveSafeProjectPath,
  validateSubfolderName
} from './pathGuard'

export const DEFAULT_SUBFOLDERS: readonly DefaultSubfolder[] = [
  'text',
  'images',
  'video',
  'audio',
  'segmentation'
] as const

export class ProjectManagerError extends Error {
  readonly code: IpcErrorCode

  constructor(code: IpcErrorCode, message: string) {
    super(message)
    this.name = 'ProjectManagerError'
    this.code = code
  }
}

async function ensureProjectLayout(rootPath: string): Promise<void> {
  const museDir = path.join(rootPath, '.muse')
  const refsDir = path.join(rootPath, 'references')
  const outputsDir = path.join(rootPath, 'outputs')

  await mkdir(museDir, { recursive: true })
  await mkdir(refsDir, { recursive: true })
  await mkdir(outputsDir, { recursive: true })

  for (const sub of DEFAULT_SUBFOLDERS) {
    await mkdir(path.join(outputsDir, sub), { recursive: true })
  }

  const assetsPath = path.join(museDir, 'assets.json')
  if (!existsSync(assetsPath)) {
    await writeJsonAtomic(assetsPath, [])
  }

  const ledgerPath = path.join(museDir, 'ledger.json')
  if (!existsSync(ledgerPath)) {
    await writeJsonAtomic(ledgerPath, [])
  }
}

function isPathInsideDir(parentDir: string, candidatePath: string): boolean {
  const resolvedParent = path.resolve(parentDir)
  const resolvedCandidate = path.resolve(candidatePath)
  const cmpParent = process.platform === 'win32' ? resolvedParent.toLowerCase() : resolvedParent
  const cmpCandidate =
    process.platform === 'win32' ? resolvedCandidate.toLowerCase() : resolvedCandidate
  const parentWithSep = cmpParent.endsWith(path.sep) ? cmpParent : cmpParent + path.sep
  return cmpCandidate.startsWith(parentWithSep)
}

function validateWorkspaceProjectName(rawName: string): { displayName: string; folderName: string } {
  if (typeof rawName !== 'string') {
    throw new ProjectManagerError('VALIDATION_ERROR', 'Project name must be a string.')
  }
  const trimmed = rawName.trim()
  if (!trimmed) {
    throw new ProjectManagerError('VALIDATION_ERROR', 'Project name cannot be empty.')
  }
  if (trimmed.includes('\0')) {
    throw new ProjectManagerError('VALIDATION_ERROR', 'Project name must not contain null bytes.')
  }
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new ProjectManagerError(
      'VALIDATION_ERROR',
      'Project name cannot contain path separators or traversal segments.'
    )
  }
  if (isWindowsReservedName(trimmed)) {
    throw new ProjectManagerError(
      'VALIDATION_ERROR',
      `Project name "${trimmed}" is reserved on Windows.`
    )
  }

  let validated: string
  try {
    validated = validateSubfolderName(trimmed)
  } catch (err) {
    if (err instanceof PathGuardError) {
      throw new ProjectManagerError('VALIDATION_ERROR', err.message)
    }
    throw err
  }

  if (validated.includes('/')) {
    throw new ProjectManagerError(
      'VALIDATION_ERROR',
      'Project name cannot contain path separators.'
    )
  }

  return { displayName: trimmed, folderName: validated }
}

async function assertDirectoryExists(rootPath: string): Promise<void> {
  try {
    const info = await stat(rootPath)
    if (!info.isDirectory()) {
      throw new ProjectManagerError('VALIDATION_ERROR', 'Selected path is not a folder.')
    }
  } catch (err) {
    if (err instanceof ProjectManagerError) throw err
    throw new ProjectManagerError('NOT_FOUND', `Project folder does not exist: ${rootPath}`)
  }
}

export class ProjectManager {
  private readonly settingsStore: SettingsStore
  private activeProject: ProjectSummary | null = null
  private readonly projectRoots = new Map<string, string>()
  private readonly listeners = new Set<(event: ProjectsChangedEvent) => void>()

  constructor(settingsStore: SettingsStore) {
    this.settingsStore = settingsStore
  }

  onChanged(listener: (event: ProjectsChangedEvent) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private async emitChanged(): Promise<void> {
    const recentProjects = await this.listRecent()
    const payload: ProjectsChangedEvent = {
      activeProject: this.activeProject,
      recentProjects
    }
    for (const listener of this.listeners) {
      try {
        listener(payload)
      } catch {
        // Ignore listener errors
      }
    }
  }

  /**
   * Loads recent project roots into memory and re-opens the last active project if it still exists.
   */
  async init(): Promise<ProjectSummary | null> {
    const settings = await this.settingsStore.get()
    for (const recent of settings.recentProjects) {
      this.projectRoots.set(recent.id, path.resolve(recent.rootPath))
    }

    if (settings.activeProjectId) {
      const target = settings.recentProjects.find((p) => p.id === settings.activeProjectId)
      if (target && existsSync(target.rootPath)) {
        try {
          return await this.open(target.rootPath)
        } catch {
          return null
        }
      }
    }
    return null
  }

  getActiveProject(): ProjectSummary | null {
    return this.activeProject
  }

  getProjectRoot(projectId: string): string | null {
    if (this.activeProject?.id === projectId) {
      return this.activeProject.rootPath
    }
    return this.projectRoots.get(projectId) ?? null
  }

  async listRecent(): Promise<ProjectSummary[]> {
    const settings = await this.settingsStore.get()
    return settings.recentProjects.map((project) => {
      const rootPath = path.resolve(project.rootPath)
      this.projectRoots.set(project.id, rootPath)
      return {
        ...project,
        rootPath,
        exists: existsSync(rootPath)
      }
    })
  }

  async openDialog(parentWindow?: BrowserWindow | null): Promise<ProjectSummary | null> {
    const electron = await import('electron')
    const options = {
      title: 'Open or Create Muse Studio Project Folder',
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>
    }
    const result = parentWindow
      ? await electron.dialog.showOpenDialog(parentWindow, options)
      : await electron.dialog.showOpenDialog(options)

    if (result.canceled || result.filePaths.length === 0) {
      return null
    }
    return this.open(result.filePaths[0])
  }

  async open(rootPath: string): Promise<ProjectSummary> {
    const resolvedRoot = path.resolve(rootPath)
    await assertDirectoryExists(resolvedRoot)
    await ensureProjectLayout(resolvedRoot)

    const projectFile = path.join(resolvedRoot, '.muse', 'project.json')
    const now = new Date().toISOString()
    const fallbackMeta: ProjectMetadata = {
      id: randomUUID(),
      name: path.basename(resolvedRoot) || 'Untitled Project',
      createdAt: now,
      updatedAt: now,
      defaultSubfolder: 'text',
      defaultModelId: 'muse-spark-1.3'
    }

    const existsMeta = existsSync(projectFile)
    const meta = existsMeta
      ? await readJsonFile<ProjectMetadata>(projectFile, fallbackMeta, ProjectMetadataSchema)
      : fallbackMeta

    if (!existsMeta) {
      await writeJsonAtomic(projectFile, meta)
    }

    const summary: ProjectSummary = {
      ...meta,
      rootPath: resolvedRoot,
      lastOpenedAt: now,
      exists: true
    }

    this.activeProject = summary
    this.projectRoots.set(summary.id, resolvedRoot)
    await this.settingsStore.upsertRecentProject(summary)
    await this.emitChanged()
    return summary
  }

  async create(rootPath: string, name?: string): Promise<ProjectSummary> {
    const resolvedRoot = path.resolve(rootPath)
    await mkdir(resolvedRoot, { recursive: true })
    await ensureProjectLayout(resolvedRoot)

    const projectFile = path.join(resolvedRoot, '.muse', 'project.json')
    const now = new Date().toISOString()
    const existing = existsSync(projectFile)
      ? await readJsonFile<ProjectMetadata | null>(projectFile, null, ProjectMetadataSchema)
      : null

    const meta: ProjectMetadata = existing
      ? {
          ...existing,
          name: name?.trim() || existing.name,
          updatedAt: now
        }
      : {
          id: randomUUID(),
          name: name?.trim() || path.basename(resolvedRoot) || 'Untitled Project',
          createdAt: now,
          updatedAt: now,
          defaultSubfolder: 'text',
          defaultModelId: 'muse-spark-1.3'
        }

    await writeJsonAtomic(projectFile, meta)

    const summary: ProjectSummary = {
      ...meta,
      rootPath: resolvedRoot,
      lastOpenedAt: now,
      exists: true
    }

    this.activeProject = summary
    this.projectRoots.set(summary.id, resolvedRoot)
    await this.settingsStore.upsertRecentProject(summary)
    await this.emitChanged()
    return summary
  }

  async close(): Promise<null> {
    this.activeProject = null
    await this.settingsStore.setActiveProjectId(null)
    await this.emitChanged()
    return null
  }

  async removeRecent(projectId: string): Promise<ProjectSummary[]> {
    if (this.activeProject?.id === projectId) {
      this.activeProject = null
    }
    this.projectRoots.delete(projectId)
    await this.settingsStore.removeRecentProject(projectId)
    const updated = await this.listRecent()
    await this.emitChanged()
    return updated
  }

  async getWorkspaceState(): Promise<WorkspaceProjectsState> {
    const settings = await this.settingsStore.get()
    const rawRoot = settings.workspaceRootPath
    if (!rawRoot) {
      return {
        workspaceRootPath: null,
        workspaceExists: false,
        projects: [],
        activeProject: this.activeProject
      }
    }

    const resolvedWorkspace = path.resolve(rawRoot)
    let isDir = false
    try {
      const info = await stat(resolvedWorkspace)
      isDir = info.isDirectory()
    } catch {
      isDir = false
    }

    if (!isDir) {
      return {
        workspaceRootPath: resolvedWorkspace,
        workspaceExists: false,
        projects: [],
        activeProject: this.activeProject
      }
    }

    const entries = await readdir(resolvedWorkspace, { withFileTypes: true })
    const projects: WorkspaceProjectItem[] = []

    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue

      const childPath = path.join(resolvedWorkspace, entry.name)
      const projectFile = path.join(childPath, '.muse', 'project.json')

      if (existsSync(projectFile)) {
        const meta = await readJsonFile<ProjectMetadata | null>(
          projectFile,
          null,
          ProjectMetadataSchema
        )
        if (meta) {
          this.projectRoots.set(meta.id, childPath)
          projects.push({
            id: meta.id,
            name: meta.name,
            folderName: entry.name,
            rootPath: childPath,
            createdAt: meta.createdAt,
            updatedAt: meta.updatedAt,
            defaultSubfolder: meta.defaultSubfolder,
            defaultModelId: meta.defaultModelId,
            initialized: true,
            exists: true
          })
          continue
        }
      }

      const uninitId = `uninit:${entry.name}`
      this.projectRoots.set(uninitId, childPath)
      projects.push({
        id: uninitId,
        name: entry.name,
        folderName: entry.name,
        rootPath: childPath,
        createdAt: null,
        updatedAt: null,
        initialized: false,
        exists: true
      })
    }

    projects.sort((a, b) => {
      if (a.initialized !== b.initialized) {
        return a.initialized ? -1 : 1
      }
      if (a.initialized && b.initialized) {
        const timeA = a.updatedAt ? Date.parse(a.updatedAt) : 0
        const timeB = b.updatedAt ? Date.parse(b.updatedAt) : 0
        if (timeA !== timeB) return timeB - timeA
      }
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
    })

    return {
      workspaceRootPath: resolvedWorkspace,
      workspaceExists: true,
      projects,
      activeProject: this.activeProject
    }
  }

  async setWorkspaceFolder(folderPath: string): Promise<WorkspaceProjectsState> {
    const resolvedPath = path.resolve(folderPath)
    await assertDirectoryExists(resolvedPath)
    await this.settingsStore.setWorkspaceRootPath(resolvedPath)
    const state = await this.getWorkspaceState()
    await this.emitChanged()
    return state
  }

  async selectWorkspaceFolder(
    parentWindow?: BrowserWindow | null
  ): Promise<WorkspaceProjectsState | null> {
    const electron = await import('electron')
    const options = {
      title: 'Select Muse Studio Workspace Folder',
      properties: ['openDirectory', 'createDirectory'] as Array<'openDirectory' | 'createDirectory'>
    }
    const result = parentWindow
      ? await electron.dialog.showOpenDialog(parentWindow, options)
      : await electron.dialog.showOpenDialog(options)

    if (result.canceled || result.filePaths.length === 0) {
      return null
    }

    const resolvedPath = path.resolve(result.filePaths[0])
    await assertDirectoryExists(resolvedPath)
    await this.settingsStore.setWorkspaceRootPath(resolvedPath)

    const scanned = await this.getWorkspaceState()
    const activeInside =
      this.activeProject !== null && isPathInsideDir(resolvedPath, this.activeProject.rootPath)

    if (!activeInside) {
      const mostRecentInitialized = scanned.projects.find((item) => item.initialized)
      if (mostRecentInitialized) {
        await this.open(mostRecentInitialized.rootPath)
      } else {
        this.activeProject = null
        await this.settingsStore.setActiveProjectId(null)
        await this.emitChanged()
      }
    } else {
      await this.emitChanged()
    }

    return this.getWorkspaceState()
  }

  async createInWorkspace(name: string): Promise<ProjectSummary> {
    const settings = await this.settingsStore.get()
    if (!settings.workspaceRootPath) {
      throw new ProjectManagerError(
        'VALIDATION_ERROR',
        'No workspace folder selected. Please select a workspace folder first.'
      )
    }

    const resolvedWorkspace = path.resolve(settings.workspaceRootPath)
    await assertDirectoryExists(resolvedWorkspace)

    const { displayName, folderName } = validateWorkspaceProjectName(name)
    let targetPath: string
    try {
      targetPath = resolveSafeProjectPath(resolvedWorkspace, folderName)
    } catch (err) {
      if (err instanceof PathGuardError) {
        throw new ProjectManagerError('VALIDATION_ERROR', err.message)
      }
      throw err
    }

    if (existsSync(targetPath)) {
      throw new ProjectManagerError(
        'CONFLICT',
        `A project named "${displayName}" already exists in this folder.`
      )
    }

    return this.create(targetPath, displayName)
  }

  async revealWorkspaceFolder(): Promise<boolean> {
    const settings = await this.settingsStore.get()
    if (!settings.workspaceRootPath) {
      throw new ProjectManagerError('NOT_FOUND', 'No workspace folder selected.')
    }
    const resolvedWorkspace = path.resolve(settings.workspaceRootPath)
    if (!existsSync(resolvedWorkspace)) {
      throw new ProjectManagerError('NOT_FOUND', 'Workspace folder does not exist on disk.')
    }
    const electron = await import('electron')
    const errorMessage = await electron.shell.openPath(resolvedWorkspace)
    return errorMessage.length === 0
  }

  async revealFolder(projectId?: string): Promise<boolean> {
    const targetId = projectId ?? this.activeProject?.id
    if (!targetId) {
      throw new ProjectManagerError('NOT_FOUND', 'No active project folder to reveal.')
    }
    const rootPath = this.getProjectRoot(targetId)
    if (!rootPath || !existsSync(rootPath)) {
      throw new ProjectManagerError('NOT_FOUND', 'Project folder does not exist on disk.')
    }
    const electron = await import('electron')
    const errorMessage = await electron.shell.openPath(rootPath)
    return errorMessage.length === 0
  }
}
