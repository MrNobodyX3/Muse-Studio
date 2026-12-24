import { useMemo, useState } from 'react'
import {
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Plus,
  Save,
  X
} from 'lucide-react'
import type { AssetRef } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'

export function ImageStudio() {
  const activeProject = useAppStore((s) => s.activeProject)
  const assets = useAppStore((s) => s.assets)
  const runs = useAppStore((s) => s.runs)
  const isRunning = useAppStore((s) => s.isRunning)
  const activeStudio = useAppStore((s) => s.activeStudio)

  const attachInput = useAppStore((s) => s.attachInput)
  const promoteOutputToReference = useAppStore((s) => s.promoteOutputToReference)
  const revealAsset = useAppStore((s) => s.revealAsset)

  const [lightboxAsset, setLightboxAsset] = useState<AssetRef | null>(null)

  const imageOutputs = useMemo(
    () =>
      assets
        .filter((a) => a.kind === 'output' && a.modality === 'image')
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [assets]
  )

  const runMap = useMemo(() => {
    const map = new Map<string, (typeof runs)[number]>()
    for (const r of runs) map.set(r.id, r)
    return map
  }, [runs])

  const generating = isRunning && activeStudio === 'image'

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
      {!activeProject ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-2">
          <ImageIcon className="w-10 h-10" style={{ color: 'var(--accent-sky)' }} />
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Image Generation & Editing Studio
          </h2>
          <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
            Open a project folder to generate images with Muse Image 2.0 or attach up to 10
            reference/output images for iterative editing.
          </p>
        </div>
      ) : (
        <>
          {generating && (
            <div
              className="rounded-xl border p-4 flex items-center gap-3"
              style={{
                backgroundColor: 'var(--status-streaming-soft)',
                borderColor: 'var(--accent-border)'
              }}
            >
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: 'var(--status-streaming)' }} />
              <div className="text-xs">
                <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>
                  Generating image(s)...
                </span>{' '}
                <span style={{ color: 'var(--text-secondary)' }}>
                  Saving output to your selected project subfolder.
                </span>
              </div>
            </div>
          )}

          {imageOutputs.length === 0 ? (
            <div className="h-[60vh] flex flex-col items-center justify-center text-center gap-2">
              <ImageIcon className="w-10 h-10" style={{ color: 'var(--text-muted)' }} />
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                No generated images yet
              </h3>
              <p className="text-xs max-w-sm" style={{ color: 'var(--text-muted)' }}>
                Enter a prompt in the composer below and press{' '}
                <kbd className="px-1.5 py-0.5 rounded border text-[10px]" style={{ borderColor: 'var(--border-strong)' }}>
                  Ctrl+Enter
                </kbd>
                . Click <strong>Use as Input</strong> on any generated image to edit or animate it.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {imageOutputs.map((asset) => {
                const run = asset.sourceRunId ? runMap.get(asset.sourceRunId) : undefined
                const promptText = asset.metadata?.prompt ?? run?.prompt ?? ''
                return (
                  <div
                    key={asset.id}
                    className="group rounded-xl border overflow-hidden flex flex-col"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)'
                    }}
                  >
                    {/* Image Canvas */}
                    <div
                      className="relative aspect-square overflow-hidden cursor-pointer"
                      style={{ backgroundColor: 'var(--bg-input)' }}
                      onClick={() => setLightboxAsset(asset)}
                    >
                      <img
                        src={asset.url}
                        alt={asset.filename}
                        className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                        loading="lazy"
                      />
                      <button
                        type="button"
                        title="Open lightbox"
                        className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-2 right-2 p-1.5 rounded-md cursor-pointer"
                        style={{
                          backgroundColor: 'rgba(11, 14, 20, 0.72)',
                          color: '#F1F5F9'
                        }}
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                      {run?.costUsd !== undefined && (
                        <span
                          className="absolute bottom-2 left-2 text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
                          style={{
                            backgroundColor: 'rgba(11, 14, 20, 0.78)',
                            color: '#10B981'
                          }}
                        >
                          ${run.costUsd.toFixed(3)}
                        </span>
                      )}
                    </div>

                    {/* Metadata & Actions */}
                    <div className="p-3 space-y-2 flex-1 flex flex-col justify-between">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="text-xs font-medium truncate"
                            style={{ color: 'var(--text-primary)' }}
                            title={asset.filename}
                          >
                            {asset.filename}
                          </span>
                          {asset.subfolder && (
                            <span
                              className="text-[9px] font-mono px-1.5 py-0.5 rounded shrink-0"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                color: 'var(--text-muted)'
                              }}
                            >
                              {asset.subfolder}
                            </span>
                          )}
                        </div>
                        {promptText && (
                          <p
                            className="text-[11px] line-clamp-2"
                            style={{ color: 'var(--text-secondary)' }}
                            title={promptText}
                          >
                            {promptText}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => attachInput(asset)}
                          className="flex-1 flex items-center justify-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer"
                          style={{
                            backgroundColor: 'var(--accent-soft)',
                            borderColor: 'var(--accent-border)',
                            color: 'var(--accent-sky)'
                          }}
                        >
                          <Plus className="w-3 h-3" />
                          Use as Input
                        </button>
                        <button
                          type="button"
                          title="Save to References"
                          onClick={() => void promoteOutputToReference(asset.id)}
                          className="p-1.5 rounded-md border cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)'
                          }}
                        >
                          <Save className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Reveal in Folder"
                          onClick={() => void revealAsset(asset.id)}
                          className="p-1.5 rounded-md border cursor-pointer"
                          style={{
                            backgroundColor: 'var(--bg-elevated)',
                            borderColor: 'var(--border-subtle)',
                            color: 'var(--text-secondary)'
                          }}
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* Lightbox Modal */}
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
                <button
                  type="button"
                  onClick={() => {
                    attachInput(lightboxAsset)
                    setLightboxAsset(null)
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Use as Input
                </button>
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
    </div>
  )
}
