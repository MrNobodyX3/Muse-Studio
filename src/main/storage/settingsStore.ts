import path from 'path'
import type { ZodType } from 'zod'
import { AppSettingsSchema } from '../../shared/ipcSchemas'
import type { AppSettings, AppSettingsPatch, ProjectSummary } from '../../shared/types'
import { readJsonFile, updateJsonAtomic } from './atomicJson'

const MAX_RECENT_PROJECTS = 25
const APP_SETTINGS_SCHEMA = AppSettingsSchema as unknown as ZodType<AppSettings>

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'dark',
  workspaceRootPath: null,
  recentProjects: [],
  activeProjectId: null,
  defaultModelId: 'muse-spark-1.3',
  defaultReasoningEffort: 'medium',
  sidebarCollapsed: false,
  inspectorCollapsed: false
}

export class SettingsStore {
  private readonly userDataPathOverride?: string
  private cachedUserDataPath?: string
  private readonly listeners = new Set<(settings: AppSettings) => void>()

  constructor(userDataPath?: string) {
    this.userDataPathOverride = userDataPath
  }

  private async getSettingsPath(): Promise<string> {
    if (this.userDataPathOverride) {
      return path.join(this.userDataPathOverride, 'settings.json')
    }
    if (!this.cachedUserDataPath) {
      const electron = await import('electron')
      this.cachedUserDataPath = electron.app.getPath('userData')
    }
    return path.join(this.cachedUserDataPath, 'settings.json')
  }

  private emit(settings: AppSettings): void {
    for (const listener of this.listeners) {
      try {
        listener(settings)
      } catch {
        // Ignore listener errors
      }
    }
  }

  onChanged(listener: (settings: AppSettings) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async get(): Promise<AppSettings> {
    const filePath = await this.getSettingsPath()
    return readJsonFile<AppSettings>(filePath, DEFAULT_SETTINGS, APP_SETTINGS_SCHEMA)
  }

  async update(patch: AppSettingsPatch): Promise<AppSettings> {
    const filePath = await this.getSettingsPath()
    const next = await updateJsonAtomic<AppSettings>(
      filePath,
      DEFAULT_SETTINGS,
      (current) => ({
        ...current,
        ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
        ...(patch.workspaceRootPath !== undefined
          ? { workspaceRootPath: patch.workspaceRootPath }
          : {}),
        ...(patch.activeProjectId !== undefined ? { activeProjectId: patch.activeProjectId } : {}),
        ...(patch.defaultModelId !== undefined ? { defaultModelId: patch.defaultModelId } : {}),
        ...(patch.defaultReasoningEffort !== undefined
          ? { defaultReasoningEffort: patch.defaultReasoningEffort }
          : {}),
        ...(patch.sidebarCollapsed !== undefined
          ? { sidebarCollapsed: patch.sidebarCollapsed }
          : {}),
        ...(patch.inspectorCollapsed !== undefined
          ? { inspectorCollapsed: patch.inspectorCollapsed }
          : {})
      }),
      APP_SETTINGS_SCHEMA
    )
    this.emit(next)
    return next
  }

  async upsertRecentProject(project: ProjectSummary): Promise<AppSettings> {
    const filePath = await this.getSettingsPath()
    const next = await updateJsonAtomic<AppSettings>(
      filePath,
      DEFAULT_SETTINGS,
      (current) => {
        const normalizedRoot =
          process.platform === 'win32'
            ? path.resolve(project.rootPath).toLowerCase()
            : path.resolve(project.rootPath)

        const filtered = current.recentProjects.filter((item) => {
          const itemRoot =
            process.platform === 'win32'
              ? path.resolve(item.rootPath).toLowerCase()
              : path.resolve(item.rootPath)
          return item.id !== project.id && itemRoot !== normalizedRoot
        })

        return {
          ...current,
          activeProjectId: project.id,
          recentProjects: [project, ...filtered].slice(0, MAX_RECENT_PROJECTS)
        }
      },
      APP_SETTINGS_SCHEMA
    )
    this.emit(next)
    return next
  }

  async removeRecentProject(projectId: string): Promise<AppSettings> {
    const filePath = await this.getSettingsPath()
    const next = await updateJsonAtomic<AppSettings>(
      filePath,
      DEFAULT_SETTINGS,
      (current) => ({
        ...current,
        activeProjectId: current.activeProjectId === projectId ? null : current.activeProjectId,
        recentProjects: current.recentProjects.filter((item) => item.id !== projectId)
      }),
      APP_SETTINGS_SCHEMA
    )
    this.emit(next)
    return next
  }

  async setActiveProjectId(projectId: string | null): Promise<AppSettings> {
    return this.update({ activeProjectId: projectId })
  }

  async setWorkspaceRootPath(workspaceRootPath: string | null): Promise<AppSettings> {
    return this.update({ workspaceRootPath })
  }
}
