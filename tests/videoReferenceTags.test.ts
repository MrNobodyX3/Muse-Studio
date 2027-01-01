import { describe, expect, it } from 'vitest'
import {
  computeVideoReferenceTags,
  parsePromptVideoTokens,
  removeAllReferencesFromPrompt,
  removeReferenceFromPrompt,
  replaceFilenameMentionsWithVideoTags,
  type VideoReferenceAsset
} from '../src/shared/videoReferenceTags'

describe('videoReferenceTags', () => {
  it('assigns positional @ImageN, @VideoN, @AudioN tags and skips extend source', () => {
    const assets = [
      { id: 'v1', modality: 'video' as const, filename: 'base.mp4' },
      { id: 'i1', modality: 'image' as const, filename: 'hero.png' },
      { id: 'i2', modality: 'image' as const, filename: 'bg.png' },
      { id: 'v2', modality: 'video' as const, filename: 'motion.mp4' },
      { id: 'a1', modality: 'audio' as const, filename: 'voice.wav' }
    ]

    const tags = computeVideoReferenceTags(assets, 'v1')
    expect(tags.get('v1')).toBeUndefined()
    expect(tags.get('i1')).toBe('@Image1')
    expect(tags.get('i2')).toBe('@Image2')
    expect(tags.get('v2')).toBe('@Video1')
    expect(tags.get('a1')).toBe('@Audio1')
  })

  it('replaces @filename mentions in video prompts with positional tags', () => {
    const assets = [
      { id: 'i1', modality: 'image' as const, filename: 'hero_v2.png' },
      { id: 'i2', modality: 'image' as const, filename: 'hero.png' },
      { id: 'a1', modality: 'audio' as const, filename: 'theme.mp3' }
    ]

    const out = replaceFilenameMentionsWithVideoTags(
      'Animate @hero_v2.png in front of @hero.png with @theme.mp3.',
      assets
    )
    expect(out).toBe('Animate @Image1 in front of @Image2 with @Audio1.')
  })

  it('parses known positional tags and leaves unknown or email-like tags as text', () => {
    const hero = { id: 'i1', modality: 'image' as const, filename: 'hero.png' }
    const motion = { id: 'v1', modality: 'video' as const, filename: 'motion.mp4' }
    const voice = { id: 'a1', modality: 'audio' as const, filename: 'voice.wav' }
    const tagToAsset = new Map<string, VideoReferenceAsset>([
      ['@Image1', hero],
      ['@Video1', motion],
      ['@Audio1', voice]
    ])

    const tokens = parsePromptVideoTokens(
      'Start @Image1, match @Video1, add @Audio1, ignore @Image9 and foo@Image1.',
      tagToAsset
    )

    expect(tokens.filter((t) => t.type === 'reference').map((t) => t.tag)).toEqual([
      '@Image1',
      '@Video1',
      '@Audio1'
    ])
    expect(tokens.filter((t) => t.type === 'text').map((t) => t.text).join('')).toContain(
      '@Image9'
    )
    expect(tokens.filter((t) => t.type === 'text').map((t) => t.text).join('')).toContain(
      'foo@Image1.'
    )
  })

  it('removes a reference tag and renumbers remaining tags in a single pass', () => {
    const assets = [
      { id: 'v0', modality: 'video' as const, filename: 'extend_src.mp4' },
      { id: 'i1', modality: 'image' as const, filename: 'first.png' },
      { id: 'i2', modality: 'image' as const, filename: 'second.png' },
      { id: 'i3', modality: 'image' as const, filename: 'third.png' }
    ]

    const result = removeReferenceFromPrompt(
      'Start on @Image1 , pan from @Image1 to @Image2\nEnd on @Image3 .',
      'i1',
      assets,
      'v0'
    )

    expect(result).toBe('Start on, pan from to @Image1\nEnd on @Image2 .')
  })

  it('strips all active reference tags while preserving newlines', () => {
    const assets = [
      { id: 'i1', modality: 'image' as const, filename: 'hero.png' },
      { id: 'v1', modality: 'video' as const, filename: 'clip.mp4' }
    ]

    const result = removeAllReferencesFromPrompt(
      'Shot with @Image1 and @Video1.\nKeep @Image9 untouched.',
      assets
    )

    expect(result).toBe('Shot with and.\nKeep @Image9 untouched.')
  })

  it('preserves indentation and whitespace on untouched lines when removing a reference', () => {
    const assets = [
      { id: 'i1', modality: 'image' as const, filename: 'first.png' },
      { id: 'i2', modality: 'image' as const, filename: 'second.png' }
    ]

    const result = removeReferenceFromPrompt(
      '  Keep this indented line  \nRemove @Image1 here, keep @Image2',
      'i1',
      assets
    )

    expect(result).toBe('  Keep this indented line  \nRemove here, keep @Image1')
  })
})
