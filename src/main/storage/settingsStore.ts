import path from 'path'
import type { ZodType } from 'zod'
import { getBuiltinInternalPrompt, type InternalPromptId } from '../../shared/internalPrompts'
import { AppSettingsSchema } from '../../shared/ipcSchemas'
import type {
  AppSettings,
  AppSettingsPatch,
  CustomPromptEntry,
  ProjectSummary
} from '../../shared/types'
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
  inspectorCollapsed: false,
  hideMixedRealtimeVoiceWarning: false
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
      (current) => {
        let nextCustomPrompts: Record<string, CustomPromptEntry> | undefined = current.customPrompts
          ? { ...current.customPrompts }
          : undefined

        if (patch.customPrompts !== undefined) {
          nextCustomPrompts = { ...(current.customPrompts ?? {}) }
          for (const [id, entry] of Object.entries(patch.customPrompts)) {
            if (entry === null) {
              delete nextCustomPrompts[id]
            } else {
              nextCustomPrompts[id] = entry
            }
          }
          if (Object.keys(nextCustomPrompts).length === 0) {
            nextCustomPrompts = undefined
          }
        }

        const { customPrompts: _prevCustomPrompts, ...restCurrent } = current

        return {
          ...restCurrent,
          ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
          ...(patch.workspaceRootPath !== undefined
            ? { workspaceRootPath: patch.workspaceRootPath }
            : {}),
          ...(patch.activeProjectId !== undefined
            ? { activeProjectId: patch.activeProjectId }
            : {}),
          ...(patch.defaultModelId !== undefined ? { defaultModelId: patch.defaultModelId } : {}),
          ...(patch.defaultReasoningEffort !== undefined
            ? { defaultReasoningEffort: patch.defaultReasoningEffort }
            : {}),
          ...(patch.sidebarCollapsed !== undefined
            ? { sidebarCollapsed: patch.sidebarCollapsed }
            : {}),
          ...(patch.inspectorCollapsed !== undefined
            ? { inspectorCollapsed: patch.inspectorCollapsed }
            : {}),
          ...(patch.hideMixedRealtimeVoiceWarning !== undefined
            ? { hideMixedRealtimeVoiceWarning: patch.hideMixedRealtimeVoiceWarning }
            : {}),
          ...(nextCustomPrompts !== undefined ? { customPrompts: nextCustomPrompts } : {})
        }
      },
      APP_SETTINGS_SCHEMA
    )
    this.emit(next)
    return next
  }

  async setCustomPrompt(
    id: InternalPromptId,
    content: string,
    baseVersion?: number
  ): Promise<AppSettings> {
    const def = getBuiltinInternalPrompt(id)
    return this.update({
      customPrompts: {
        [id]: {
          content: content.trim(),
          updatedAt: new Date().toISOString(),
          baseVersion: baseVersion ?? def.version
        }
      }
    })
  }

  async resetCustomPrompt(id: InternalPromptId): Promise<AppSettings> {
    return this.update({
      customPrompts: {
        [id]: null
      }
    })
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
