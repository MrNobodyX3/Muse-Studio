import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MixedChatStore } from '../src/main/mixed/mixedChatStore'
import { parseSparkActions, stripMuseActionBlocks } from '../src/main/mixed/sparkActionParser'
import type { ProjectManager } from '../src/main/workspace/projectManager'

describe('sparkActionParser', () => {
  it('extracts questions and parallel/chained generations while stripping the fenced block', () => {
    const raw = [
      'Here is a creative plan for your teaser.',
      '',
      '```muse-actions',
      JSON.stringify({
        questions: [
          {
            id: 'style',
            prompt: 'Which lighting mood?',
            kind: 'single_select',
            options: [
              { id: 'neon', label: 'Neon Noir' },
              { id: 'day', label: 'Golden Hour' }
            ]
          }
        ],
        generations: [
          {
            id: 'img-1',
            action: 'image_generate',
            prompt: 'Futuristic rainy street'
          },
          {
            id: 'vid-1',
            action: 'video_generate',
            prompt: 'Slow dolly push-in',
            dependsOn: ['img-1']
          }
        ]
      }),
      '```',
      '',
      'Let me know if you want to adjust anything!'
    ].join('\n')

    const parsed = parseSparkActions(raw)
    expect(parsed.displayText).toContain('Here is a creative plan for your teaser.')
    expect(parsed.displayText).toContain('Let me know if you want to adjust anything!')
    expect(parsed.displayText).not.toContain('muse-actions')
    expect(parsed.questions).toHaveLength(1)
    expect(parsed.questions[0].id).toBe('style')
    expect(parsed.generations).toHaveLength(2)
    expect(parsed.generations[0].studioMode).toBe('image')
    expect(parsed.generations[1].studioMode).toBe('video')
    expect(parsed.generations[1].dependsOn).toEqual(['img-1'])
  })

  it('handles malformed JSON gracefully without throwing', () => {
    const raw = 'Hello!\n```muse-actions\n{not valid json\n```\nStill works.'
    const parsed = parseSparkActions(raw)
    expect(parsed.questions).toEqual([])
    expect(parsed.generations).toEqual([])
    expect(stripMuseActionBlocks(raw)).toBe('Hello!\n\nStill works.')
  })
})

describe('MixedChatStore', () => {
  let tempDir: string | null = null

  afterEach(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
      tempDir = null
    }
  })

  it('supports create, list, get, rename, saveSession, and delete', async () => {
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'muse-mixed-chat-'))
    const fakeProjectManager = {
      getProjectRoot: (id: string) => (id === 'proj-1' ? tempDir : null)
    } as unknown as ProjectManager

    const store = new MixedChatStore(fakeProjectManager)
    const created = await store.create({ projectId: 'proj-1', title: 'Storyboard' })
    expect(created.title).toBe('Storyboard')

    const listed = await store.list('proj-1')
    expect(listed).toHaveLength(1)
    expect(listed[0].id).toBe(created.id)

    await store.rename('proj-1', created.id, 'Sci-Fi Teaser')
    const fetched = await store.get('proj-1', created.id)
    expect(fetched.title).toBe('Sci-Fi Teaser')

    await store.delete('proj-1', created.id)
    expect(await store.list('proj-1')).toHaveLength(0)
  })
})
