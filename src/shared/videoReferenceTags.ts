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
