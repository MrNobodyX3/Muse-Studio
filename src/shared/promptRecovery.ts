import type { AssetRef, RunRecord } from './types'

export interface ResolvedGenerationPrompts {
  originalPrompt: string
  enhancedPrompt: string
  enhancerModelId?: string
  hasAny: boolean
}

export function resolveGenerationPrompts(
  asset?: AssetRef | null,
  run?: RunRecord | null
): ResolvedGenerationPrompts {
  const originalPrompt = (
    asset?.metadata?.originalPrompt ??
    run?.prompt ??
    asset?.metadata?.prompt ??
    ''
  ).trim()
  const rawEnhanced = (asset?.metadata?.enhancedPrompt ?? run?.refinedPrompt ?? '').trim()
  const enhancerModelId = asset?.metadata?.promptReasoningModelId ?? run?.promptReasoningModelId
  const enhancedPrompt =
    rawEnhanced && (rawEnhanced !== originalPrompt || Boolean(enhancerModelId)) ? rawEnhanced : ''

  return {
    originalPrompt,
    enhancedPrompt,
    enhancerModelId,
    hasAny: Boolean(originalPrompt || enhancedPrompt)
  }
}
