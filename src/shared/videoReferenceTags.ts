import type { AssetRef } from './types'

export type VideoReferenceAsset = Pick<AssetRef, 'id' | 'modality' | 'filename'>

/**
 * Computes the Meta Video API positional reference tag (`@Image1`, `@Video1`, `@Audio1`, ...)
 * for each input asset, matching the exact ordering sent in `reference_images`,
 * `reference_videos`, and `reference_audios`.
 *
 * The extend-mode `previous_video` source asset is omitted from the map because it is sent
 * as `previous_video` rather than a positional reference.
 */
export function computeVideoReferenceTags(
  assets: ReadonlyArray<VideoReferenceAsset>,
  extendSourceId?: string
): Map<string, string> {
  const tags = new Map<string, string>()
  let imageIdx = 0
  let videoIdx = 0
  let audioIdx = 0
  let matchedExtend = false

  for (const asset of assets) {
    if (asset.modality === 'video') {
      if (extendSourceId && !matchedExtend && asset.id === extendSourceId) {
        matchedExtend = true
        continue
      }
      videoIdx += 1
      tags.set(asset.id, `@Video${videoIdx}`)
    } else if (asset.modality === 'audio') {
      audioIdx += 1
      tags.set(asset.id, `@Audio${audioIdx}`)
    } else {
      imageIdx += 1
      tags.set(asset.id, `@Image${imageIdx}`)
    }
  }

  return tags
}

export type PromptToken<TAsset = VideoReferenceAsset> =
  | { type: 'text'; text: string; start: number; end: number }
  | { type: 'reference'; tag: string; asset: TAsset; start: number; end: number }

const VIDEO_TAG_PATTERN = /@(?:Image|Video|Audio)\d+\b/g

/**
 * Splits a prompt string into plain text and resolved video reference tag tokens.
 * Unknown tags or email-like strings (preceded by `[A-Za-z0-9_]`) remain plain text.
 */
export function parsePromptVideoTokens<TAsset = VideoReferenceAsset>(
  prompt: string,
  tagToAsset: ReadonlyMap<string, TAsset>
): Array<PromptToken<TAsset>> {
  if (!prompt) return []

  const tokens: Array<PromptToken<TAsset>> = []
  let lastIndex = 0

  const appendText = (start: number, end: number) => {
    if (end <= start) return
    const text = prompt.slice(start, end)
    const prev = tokens[tokens.length - 1]
    if (prev && prev.type === 'text') {
      prev.text += text
      prev.end = end
    } else {
      tokens.push({ type: 'text', text, start, end })
    }
  }

  VIDEO_TAG_PATTERN.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = VIDEO_TAG_PATTERN.exec(prompt)) !== null) {
    const start = match.index
    const tag = match[0]
    const end = start + tag.length
    const prevChar = start > 0 ? prompt[start - 1] : ''
    const isBoundaryValid = !prevChar || !/[A-Za-z0-9_]/.test(prevChar)
    const asset = isBoundaryValid ? tagToAsset.get(tag) : undefined

    if (asset) {
      appendText(lastIndex, start)
      tokens.push({ type: 'reference', tag, asset, start, end })
      lastIndex = end
    }
  }

  appendText(lastIndex, prompt.length)
  return tokens
}

function cleanupLineWhitespace(line: string): string {
  return line
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,!?;:)\]])/g, '$1')
    .replace(/^[ \t]+|[ \t]+$/g, '')
}

/**
 * Removes all occurrences of a detached asset's positional tag from a video prompt
 * and remaps remaining tags to their new positional indices in a single pass.
 * Only lines where a tag was removed have extra whitespace cleaned up.
 */
export function removeReferenceFromPrompt(
  prompt: string,
  removedAssetId: string,
  assets: ReadonlyArray<VideoReferenceAsset>,
  extendSourceId?: string
): string {
  if (!prompt || assets.length === 0) return prompt

  const oldTags = computeVideoReferenceTags(assets, extendSourceId)
  const removedTag = oldTags.get(removedAssetId)
  if (!removedTag) return prompt

  const remainingAssets = assets.filter((a) => a.id !== removedAssetId)
  const nextExtendId = extendSourceId === removedAssetId ? undefined : extendSourceId
  const newTags = computeVideoReferenceTags(remainingAssets, nextExtendId)

  const remap = new Map<string, string>()
  for (const asset of assets) {
    const oldTag = oldTags.get(asset.id)
    if (!oldTag) continue
    if (asset.id === removedAssetId) {
      remap.set(oldTag, '')
    } else {
      const nextTag = newTags.get(asset.id)
      remap.set(oldTag, nextTag ?? '')
    }
  }

  return prompt
    .split('\n')
    .map((line) => {
      let removedOnLine = false
      const replaced = line.replace(VIDEO_TAG_PATTERN, (match, offset: number) => {
        const prevChar = offset > 0 ? line[offset - 1] : ''
        if (prevChar && /[A-Za-z0-9_]/.test(prevChar)) return match
        if (!remap.has(match)) return match
        const next = remap.get(match) ?? ''
        if (next === '') removedOnLine = true
        return next
      })
      return removedOnLine ? cleanupLineWhitespace(replaced) : replaced
    })
    .join('\n')
}

/**
 * Strips all active positional reference tags from a video prompt and cleans up whitespace
 * only on lines where tags were removed.
 */
export function removeAllReferencesFromPrompt(
  prompt: string,
  assets: ReadonlyArray<VideoReferenceAsset>,
  extendSourceId?: string
): string {
  if (!prompt || assets.length === 0) return prompt

  const oldTags = computeVideoReferenceTags(assets, extendSourceId)
  if (oldTags.size === 0) return prompt

  const activeTags = new Set(oldTags.values())
  return prompt
    .split('\n')
    .map((line) => {
      let removedOnLine = false
      const replaced = line.replace(VIDEO_TAG_PATTERN, (match, offset: number) => {
        const prevChar = offset > 0 ? line[offset - 1] : ''
        if (prevChar && /[A-Za-z0-9_]/.test(prevChar)) return match
        if (!activeTags.has(match)) return match
        removedOnLine = true
        return ''
      })
      return removedOnLine ? cleanupLineWhitespace(replaced) : replaced
    })
    .join('\n')
}

/**
 * Replaces any `@<filename>` mentions in a video prompt with their corresponding
 * `@ImageN` / `@VideoN` / `@AudioN` positional tags expected by `POST /v1/videos`.
 */
export function replaceFilenameMentionsWithVideoTags(
  prompt: string,
  assets: ReadonlyArray<VideoReferenceAsset>,
  extendSourceId?: string
): string {
  if (!prompt || assets.length === 0) return prompt
  const tagMap = computeVideoReferenceTags(assets, extendSourceId)
  if (tagMap.size === 0) return prompt

  const pairs = assets
    .map((asset) => ({ filename: asset.filename, tag: tagMap.get(asset.id) }))
    .filter((pair): pair is { filename: string; tag: string } => Boolean(pair.tag && pair.filename))
    .sort((a, b) => b.filename.length - a.filename.length)

  let result = prompt
  for (const { filename, tag } of pairs) {
    const escaped = filename.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`@${escaped}(?=$|[\\s.,!?;:'")\\]])`, 'g')
    result = result.replace(regex, tag)
  }
  return result
}
