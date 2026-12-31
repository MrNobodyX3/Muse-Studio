import { useMemo, useState } from 'react'
import {
  AudioLines,
  Check,
  Clapperboard,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Scan,
  Sparkles,
  X
} from 'lucide-react'
import type { AssetRef, MixedGenerationCard } from '@shared/types'
import { useAppStore } from '../../../store/useAppStore'

interface MixedMediaCardProps {
  messageId: string
  generation: MixedGenerationCard
}

const MODALITY_META = {
  image: { label: 'Image', icon: ImageIcon },
  video: { label: 'Video', icon: Clapperboard },
  voice: { label: 'Voice', icon: AudioLines },
  segment: { label: 'Segment', icon: Scan }
} as const

export function MixedMediaCard({ messageId, generation }: MixedMediaCardProps) {
  const assets = useAppStore((s) => s.assets)
  const attachedInputs = useAppStore((s) => s.attachedInputs)
  const attachInput = useAppStore((s) => s.attachInput)
  const detachInput = useAppStore((s) => s.detachInput)
  const revealAsset = useAppStore((s) => s.revealAsset)
  const retryMixedGeneration = useAppStore((s) => s.retryMixedGeneration)
  const cancelMixedTurn = useAppStore((s) => s.cancelMixedTurn)
  const startVideoExtend = useAppStore((s) => s.startVideoExtend)
  const pushToast = useAppStore((s) => s.pushToast)

  const [lightboxAsset, setLightboxAsset] = useState<AssetRef | null>(null)

  const attachedIdSet = useMemo(
    () => new Set(attachedInputs.map((a) => a.id)),
    [attachedInputs]
  )

  const outputAssets = useMemo(() => {
    const map = new Map<string, AssetRef>()
    for (const a of assets) map.set(a.id, a)
    return generation.outputAssetIds
      .map((id) => map.get(id))
      .filter((a): a is AssetRef => Boolean(a))
  }, [assets, generation.outputAssetIds])

  const meta = MODALITY_META[generation.studioMode]
  const Icon = meta.icon
  const isActive =
    generation.status === 'queued' ||
    generation.status === 'running' ||
    generation.status === 'streaming'
  const isFailed = generation.status === 'failed'
  const isCompleted = generation.status === 'completed'

  const statusColor = isFailed
    ? 'var(--status-error)'
    : isCompleted
      ? 'var(--status-success)'
      : 'var(--status-streaming)'

  const statusBg = isFailed
    ? 'var(--status-error-soft)'
    : isCompleted
      ? 'rgba(16, 185, 129, 0.14)'
      : 'var(--status-streaming-soft)'

  const paramEntries = useMemo(() => {
    if (!generation.params) return []
    return Object.entries(generation.params).filter(
      ([, v]) => v !== undefined && v !== null && v !== ''
    )
  }, [generation.params])

  return (
    <>
      <div
        className="rounded-xl border p-3 mt-3 space-y-2.5"
        style={{
          backgroundColor: 'var(--bg-input)',
          borderColor: isActive ? 'var(--accent-border)' : 'var(--border-subtle)'
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border shrink-0"
              style={{
                backgroundColor: 'var(--accent-soft)',
                borderColor: 'var(--accent-border)',
                color: 'var(--accent-sky)'
              }}
            >
              <Icon className="w-3 h-3" />
              {meta.label}
            </span>
            <span className="text-[11px] font-mono truncate" style={{ color: 'var(--text-secondary)' }}>
              {generation.modelId}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {generation.costUsd !== undefined && generation.costUsd > 0 && (
              <span
                className="text-[10px] font-mono tabular-nums"
                style={{ color: 'var(--status-success)' }}
              >
                ${generation.costUsd.toFixed(4)}
              </span>
            )}
            <span
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium capitalize"
              style={{ backgroundColor: statusBg, color: statusColor }}
            >
              {isActive && <Loader2 className="w-2.5 h-2.5 animate-spin" />}
              {generation.status}
            </span>
            {isActive && (
              <button
                type="button"
                onClick={() => void cancelMixedTurn()}
                className="px-1.5 py-0.5 rounded border text-[10px] font-medium cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--status-error)'
                }}
                title="Cancel active generations"
              >
                Cancel
              </button>
            )}
          </div>
        </div>

        {/* Prompt */}
        {generation.prompt && (
          <div className="space-y-1">
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => {
                  window.dispatchEvent(
                    new CustomEvent('muse:mixed-reuse-prompt', {
                      detail: { prompt: generation.prompt }
                    })
                  )
                  pushToast('info', 'Loaded prompt into chat composer.')
                }}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium border cursor-pointer hover:opacity-90"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent-sky)'
                }}
              >
                <RotateCcw className="w-2.5 h-2.5" />
                Reuse Prompt
              </button>
            </div>
            <p className="text-xs leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--text-primary)' }}>
              {generation.prompt}
            </p>
          </div>
        )}

        {/* Parameter chips */}
        {paramEntries.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {paramEntries.map(([key, value]) => (
              <span
                key={key}
                className="text-[10px] font-mono px-1.5 py-0.5 rounded border"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-muted)'
                }}
              >
                {key}: {String(value)}
              </span>
            ))}
          </div>
        )}

        {/* Progress Bar */}
        {isActive && (
          <div className="space-y-1">
            <div
              className="w-full h-1.5 rounded-full overflow-hidden"
              style={{ backgroundColor: 'var(--bg-surface)' }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(8, Math.min(100, generation.progress ?? 30))}%`,
                  backgroundColor: 'var(--accent-primary)'
                }}
              />
            </div>
            {generation.progress !== undefined && (
              <span className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                {Math.round(generation.progress)}%
              </span>
            )}
          </div>
        )}

        {/* Error */}
        {isFailed && generation.error && (
          <div
            className="rounded-lg px-2.5 py-2 text-xs flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--status-error-soft)',
              color: 'var(--status-error)'
            }}
          >
            <span className="break-words">{generation.error.message}</span>
            <button
              type="button"
              onClick={() => void retryMixedGeneration(messageId, generation.id)}
              className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)'
              }}
            >
              <RefreshCw className="w-3 h-3" />
              Retry
            </button>
          </div>
        )}

        {/* Rendered Outputs */}
        {outputAssets.length > 0 && (
          <div className={outputAssets.length > 1 ? 'grid grid-cols-1 sm:grid-cols-2 gap-2' : 'space-y-2'}>
            {outputAssets.map((asset) => {
              const isAttached = attachedIdSet.has(asset.id)
              return (
              <div
                key={asset.id}
                className="rounded-lg border overflow-hidden"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: isAttached ? 'var(--accent-border)' : 'var(--border-subtle)'
                }}
              >
                {asset.modality === 'image' && (
                  <div
                    className="relative group cursor-pointer"
                    onClick={() => setLightboxAsset(asset)}
                  >
                    <img
                      src={asset.url}
                      alt={asset.filename}
                      className="w-full max-h-72 object-contain block"
                      style={{ backgroundColor: 'var(--bg-canvas)' }}
                    />
                    <button
                      type="button"
                      title="Open lightbox"
                      className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-2 right-2 p-1.5 rounded-md cursor-pointer"
                      style={{ backgroundColor: 'rgba(11, 14, 20, 0.72)', color: '#F1F5F9' }}
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {asset.modality === 'video' && (
                  <video
                    src={asset.url}
                    controls
                    className="w-full max-h-80 block bg-black"
                  />
                )}

                {asset.modality === 'audio' && (
                  <div className="p-2.5">
                    <audio src={asset.url} controls className="w-full h-9" />
                  </div>
                )}

                <div className="px-2.5 py-2 flex items-center justify-between gap-2 flex-wrap border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                  <span
                    className="text-[11px] font-mono truncate max-w-[180px]"
                    style={{ color: 'var(--text-secondary)' }}
                    title={asset.filename}
                  >
                    {asset.filename}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => (isAttached ? detachInput(asset.id) : attachInput(asset))}
                      title={
                        isAttached
                          ? 'Currently attached as input (click to remove)'
                          : 'Attach as input for next message'
                      }
                      className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium border cursor-pointer"
                      style={
                        isAttached
                          ? {
                              backgroundColor: 'rgba(16, 185, 129, 0.14)',
                              borderColor: 'var(--status-success)',
                              color: 'var(--status-success)'
                            }
                          : {
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent-border)',
                              color: 'var(--accent-sky)'
                            }
                      }
                    >
                      {isAttached ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                      {isAttached ? 'Using as Input' : 'Use as Input'}
                    </button>
                    {asset.modality === 'video' && (
                      <button
                        type="button"
                        onClick={() => startVideoExtend(asset.id)}
                        className="flex items-center gap-1 px-2 py-1 rounded text-[10px] font-medium border cursor-pointer"
                        style={{
                          backgroundColor: 'var(--bg-elevated)',
                          borderColor: 'var(--border-subtle)',
                          color: 'var(--text-primary)'
                        }}
                      >
                        <Sparkles className="w-3 h-3" />
                        Extend
                      </button>
                    )}
                    <button
                      type="button"
                      title="Reveal in Folder"
                      onClick={() => void revealAsset(asset.id)}
                      className="p-1 rounded border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-secondary)'
                      }}
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Lightbox */}
      {lightboxAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6"
          style={{ backgroundColor: 'rgba(0,0,0,0.85)' }}
          onClick={() => setLightboxAsset(null)}
        >
          <div
            className="max-w-5xl max-h-[90vh] flex flex-col rounded-xl border overflow-hidden shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between px-4 py-2.5 border-b"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <span className="text-xs font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                {lightboxAsset.filename}
              </span>
              <div className="flex items-center gap-2">
                {(() => {
                  const isLightboxAttached = attachedIdSet.has(lightboxAsset.id)
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (isLightboxAttached) {
                          detachInput(lightboxAsset.id)
                        } else {
                          attachInput(lightboxAsset)
                          setLightboxAsset(null)
                        }
                      }}
                      className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-white cursor-pointer"
                      style={{
                        backgroundColor: isLightboxAttached
                          ? 'var(--status-success)'
                          : 'var(--accent-primary)'
                      }}
                    >
                      {isLightboxAttached ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      {isLightboxAttached ? 'Using as Input' : 'Use as Input'}
                    </button>
                  )
                })()}
                <button
                  type="button"
                  onClick={() => setLightboxAsset(null)}
                  className="p-1 rounded cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 flex items-center justify-center overflow-auto">
              <img
                src={lightboxAsset.url}
                alt={lightboxAsset.filename}
                className="max-w-full max-h-[75vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </>
  )
}
