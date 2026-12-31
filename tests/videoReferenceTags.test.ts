import { describe, expect, it } from 'vitest'
import {
  computeVideoReferenceTags,
  replaceFilenameMentionsWithVideoTags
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
})
