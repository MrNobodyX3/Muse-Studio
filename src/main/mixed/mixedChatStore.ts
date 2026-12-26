import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import { MixedChatSessionSchema, MixedChatSummarySchema } from '@shared/ipcSchemas'
import { DEFAULT_MODEL_BY_STUDIO } from '@shared/modelCatalog'
import type { MixedChatSession, MixedChatSummary } from '@shared/types'
import { readJsonFile, writeJsonAtomic } from '../storage/atomicJson'
import type { ProjectManager } from '../workspace/projectManager'
import { ProjectManagerError } from '../workspace/projectManager'
import { resolveSafeProjectPath } from '../workspace/pathGuard'
import { z } from 'zod'

const MixedChatIndexSchema = z.array(MixedChatSummarySchema)

function toSummary(session: MixedChatSession): MixedChatSummary {
  const lastMsg = session.messages[session.messages.length - 1]
  const rawPreview = lastMsg?.text?.trim() || (lastMsg?.generations?.length ? `${lastMsg.generations.length} generation(s)` : '')
  return {
    id: session.id,
    projectId: session.projectId,
    title: session.title,
    sparkModelId: session.sparkModelId,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    messageCount: session.messages.length,
    lastMessagePreview: rawPreview.slice(0, 120)
  }
}

export class MixedChatStore {
  private readonly projectManager: ProjectManager

  constructor(projectManager: ProjectManager) {
    this.projectManager = projectManager
  }

  private getChatsDir(projectId: string): string {
    const root = this.projectManager.getProjectRoot(projectId)
    if (!root) {
      throw new ProjectManagerError('NOT_FOUND', `Project not found: ${projectId}`)
    }
    return path.join(root, '.muse', 'chats')
  }

  private getIndexPath(projectId: string): string {
    return path.join(this.getChatsDir(projectId), 'index.json')
  }

  private getSessionPath(projectId: string, chatId: string): string {
    return resolveSafeProjectPath(this.getChatsDir(projectId), `${chatId}.json`)
  }

  private async ensureDir(projectId: string): Promise<string> {
    const dir = this.getChatsDir(projectId)
    await mkdir(dir, { recursive: true })
    return dir
  }

  async list(projectId: string): Promise<MixedChatSummary[]> {
    const indexPath = this.getIndexPath(projectId)
    const items = await readJsonFile<MixedChatSummary[]>(indexPath, [], MixedChatIndexSchema)
    return [...items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(projectId: string, chatId: string): Promise<MixedChatSession> {
    const sessionPath = this.getSessionPath(projectId, chatId)
    if (!existsSync(sessionPath)) {
      throw new ProjectManagerError('NOT_FOUND', `Chat not found: ${chatId}`)
    }
    return readJsonFile<MixedChatSession>(
      sessionPath,
      {
        id: chatId,
        projectId,
        title: 'Untitled Chat',
        sparkModelId: DEFAULT_MODEL_BY_STUDIO.mixed,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        messages: []
      },
      MixedChatSessionSchema
    )
  }

  async create(input: {
    projectId: string
    title?: string
    sparkModelId?: string
    systemPrompt?: string
  }): Promise<MixedChatSession> {
    await this.ensureDir(input.projectId)
    const now = new Date().toISOString()
    const session: MixedChatSession = {
      id: randomUUID(),
      projectId: input.projectId,
      title: input.title?.trim() || 'New Mixed Chat',
      sparkModelId: input.sparkModelId?.trim() || DEFAULT_MODEL_BY_STUDIO.mixed,
      ...(input.systemPrompt?.trim() ? { systemPrompt: input.systemPrompt.trim() } : {}),
      createdAt: now,
      updatedAt: now,
      messages: []
    }
    await this.saveSession(session)
    return session
  }

  async saveSession(session: MixedChatSession): Promise<MixedChatSummary> {
    await this.ensureDir(session.projectId)
    const updated: MixedChatSession = {
      ...session,
      updatedAt: new Date().toISOString()
    }
    const sessionPath = this.getSessionPath(session.projectId, session.id)
    await writeJsonAtomic(sessionPath, updated)

    const summary = toSummary(updated)
    const indexPath = this.getIndexPath(session.projectId)
    const existing = await readJsonFile<MixedChatSummary[]>(indexPath, [], MixedChatIndexSchema)
    const next = existing.filter((item) => item.id !== summary.id)
    next.unshift(summary)
    next.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    await writeJsonAtomic(indexPath, next)

    return summary
  }

  async rename(projectId: string, chatId: string, title: string): Promise<MixedChatSummary> {
    const session = await this.get(projectId, chatId)
    session.title = title.trim() || session.title
    return this.saveSession(session)
  }

  async delete(projectId: string, chatId: string): Promise<boolean> {
    const sessionPath = this.getSessionPath(projectId, chatId)
    if (existsSync(sessionPath)) {
      await unlink(sessionPath).catch(() => undefined)
    }
    const indexPath = this.getIndexPath(projectId)
    const existing = await readJsonFile<MixedChatSummary[]>(indexPath, [], MixedChatIndexSchema)
    const next = existing.filter((item) => item.id !== chatId)
    if (existsSync(this.getChatsDir(projectId))) {
      await writeJsonAtomic(indexPath, next)
    }
    return true
  }
}
