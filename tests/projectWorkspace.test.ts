import { existsSync } from 'fs'
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettingsStore } from '../src/main/storage/settingsStore'
import { ProjectManager, ProjectManagerError } from '../src/main/workspace/projectManager'

describe('ProjectManager workspace folder support', () => {
  let tempRoot: string
  let userDataDir: string
  let workspaceDir: string
  let settingsStore: SettingsStore
  let manager: ProjectManager

  beforeEach(async () => {
    tempRoot = await mkdtemp(path.join(tmpdir(), 'muse-workspace-test-'))
    userDataDir = path.join(tempRoot, 'userdata')
    workspaceDir = path.join(tempRoot, 'projects')
    await mkdir(userDataDir, { recursive: true })
    await mkdir(workspaceDir, { recursive: true })

    settingsStore = new SettingsStore(userDataDir)
    manager = new ProjectManager(settingsStore)
  })

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('returns empty workspace state when no workspace folder is configured', async () => {
    const state = await manager.getWorkspaceState()
    expect(state.workspaceRootPath).toBeNull()
    expect(state.workspaceExists).toBe(false)
    expect(state.projects).toEqual([])
    expect(state.activeProject).toBeNull()
  })

  it('parses legacy settings.json without workspaceRootPath cleanly', async () => {
    const legacySettings = {
      theme: 'dark',
      recentProjects: [],
      activeProjectId: null,
      defaultModelId: 'muse-spark-1.3',
      defaultReasoningEffort: 'medium',
      sidebarCollapsed: false,
      inspectorCollapsed: false
    }
    await writeFile(path.join(userDataDir, 'settings.json'), JSON.stringify(legacySettings), 'utf-8')

    const settings = await settingsStore.get()
    expect(settings.workspaceRootPath).toBeNull()
  })

  it('sets a workspace folder, creates multiple projects inside it, lists them, and switches active project', async () => {
    const initialState = await manager.setWorkspaceFolder(workspaceDir)
    expect(initialState.workspaceRootPath).toBe(path.resolve(workspaceDir))
    expect(initialState.workspaceExists).toBe(true)
    expect(initialState.projects).toEqual([])

    const projectA = await manager.createInWorkspace('Alpha Campaign')
    expect(projectA.name).toBe('Alpha Campaign')
    expect(projectA.rootPath).toBe(path.join(path.resolve(workspaceDir), 'Alpha Campaign'))
    expect(existsSync(path.join(projectA.rootPath, '.muse', 'project.json'))).toBe(true)
    expect(existsSync(path.join(projectA.rootPath, 'references'))).toBe(true)
    expect(existsSync(path.join(projectA.rootPath, 'outputs'))).toBe(true)
    expect(manager.getActiveProject()?.id).toBe(projectA.id)

    // Small delay so updatedAt ordering is deterministic
    await new Promise((r) => setTimeout(r, 15))

    const projectB = await manager.createInWorkspace('Beta Launch')
    expect(projectB.rootPath).toBe(path.join(path.resolve(workspaceDir), 'Beta Launch'))
    expect(manager.getActiveProject()?.id).toBe(projectB.id)

    const listed = await manager.getWorkspaceState()
    expect(listed.projects).toHaveLength(2)
    expect(listed.projects.map((p) => p.name)).toEqual(['Beta Launch', 'Alpha Campaign'])
    expect(listed.projects.every((p) => p.initialized)).toBe(true)
    expect(listed.activeProject?.id).toBe(projectB.id)

    // Switch active project back to Alpha Campaign
    const switched = await manager.open(projectA.rootPath)
    expect(switched.id).toBe(projectA.id)
    expect(manager.getActiveProject()?.id).toBe(projectA.id)
  })

  it('lazily lists non-Muse subfolders without writing .muse/ and skips hidden/node_modules dirs', async () => {
    await manager.setWorkspaceFolder(workspaceDir)
    await manager.createInWorkspace('Initialized One')

    const plainFolder = path.join(workspaceDir, 'Existing Draft')
    await mkdir(plainFolder, { recursive: true })
    await mkdir(path.join(workspaceDir, '.git'), { recursive: true })
    await mkdir(path.join(workspaceDir, '.muse'), { recursive: true })
    await mkdir(path.join(workspaceDir, 'node_modules'), { recursive: true })
    await writeFile(path.join(workspaceDir, 'notes.txt'), 'ignore files', 'utf-8')

    const state = await manager.getWorkspaceState()
    expect(state.projects.map((p) => p.folderName)).toEqual(['Initialized One', 'Existing Draft'])

    const plainItem = state.projects.find((p) => p.folderName === 'Existing Draft')
    expect(plainItem?.initialized).toBe(false)
    expect(plainItem?.createdAt).toBeNull()
    expect(plainItem?.updatedAt).toBeNull()
    expect(existsSync(path.join(plainFolder, '.muse'))).toBe(false)

    // Opening the plain folder initializes .muse/ on demand
    const opened = await manager.open(plainFolder)
    expect(opened.name).toBe('Existing Draft')
    expect(existsSync(path.join(plainFolder, '.muse', 'project.json'))).toBe(true)
  })

  it('rejects duplicate, empty, traversal, separator, and Windows reserved project names', async () => {
    await expect(manager.createInWorkspace('No Workspace Yet')).rejects.toMatchObject({
      code: 'VALIDATION_ERROR'
    })

    await manager.setWorkspaceFolder(workspaceDir)
    await manager.createInWorkspace('My Project')

    await expect(manager.createInWorkspace('My Project')).rejects.toThrow(
      'A project named "My Project" already exists in this folder.'
    )

    try {
      await manager.createInWorkspace('My Project')
      expect.unreachable('Expected conflict error')
    } catch (err) {
      expect(err).toBeInstanceOf(ProjectManagerError)
      expect((err as ProjectManagerError).code).toBe('CONFLICT')
    }

    const invalidNames = ['', '   ', '.', '..', '../escape', 'a/b', 'a\\b', 'CON', 'nul', 'AUX.txt']
    for (const badName of invalidNames) {
      await expect(manager.createInWorkspace(badName)).rejects.toMatchObject({
        code: 'VALIDATION_ERROR'
      })
    }
  })

  it('rejects setting a non-existent path or file as workspace folder', async () => {
    const missingPath = path.join(tempRoot, 'does-not-exist')
    await expect(manager.setWorkspaceFolder(missingPath)).rejects.toMatchObject({
      code: 'NOT_FOUND'
    })

    const filePath = path.join(tempRoot, 'not-a-dir.txt')
    await writeFile(filePath, 'hello', 'utf-8')
    await expect(manager.setWorkspaceFolder(filePath)).rejects.toMatchObject({
      code: 'VALIDATION_ERROR'
    })
  })
})
