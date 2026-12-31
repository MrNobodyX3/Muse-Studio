import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  X
} from 'lucide-react'
import { resolveGenerationPrompts } from '@shared/promptRecovery'
import type { AssetRef } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'
import { useAutoScrollToBottom } from '../../hooks/useAutoScrollToBottom'
import { PromptRecoveryBlock } from '../common/PromptRecoveryBlock'

export function ImageStudio() {
  const activeProject = useAppStore((s) => s.activeProject)
  const assets = useAppStore((s) => s.assets)
  const runs = useAppStore((s) => s.runs)
  const isRunning = useAppStore((s) => s.isRunning)
  const activeStudio = useAppStore((s) => s.activeStudio)
  const feedLayout = useAppStore((s) => s.feedLayout)

  const attachInput = useAppStore((s) => s.attachInput)
  const promoteOutputToReference = useAppStore((s) => s.promoteOutputToReference)
  const revealAsset = useAppStore((s) => s.revealAsset)
  const renameAsset = useAppStore((s) => s.renameAsset)
  const reusePrompt = useAppStore((s) => s.reusePrompt)

  const [lightboxAsset, setLightboxAsset] = useState<AssetRef | null>(null)
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const renameHandledRef = useRef(false)

  useEffect(() => {
    if (!lightboxAsset) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxAsset(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [lightboxAsset])

  const commitRename = (asset: AssetRef, cancel = false) => {
    if (renameHandledRef.current) return
    renameHandledRef.current = true
    const next = renameDraft.trim()
    setRenamingId(null)
    if (!cancel && next && next !== asset.filename) {
      void renameAsset(asset.id, next)
    }
  }

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const imageOutputs = useMemo(
    () =>
      assets
        .filter((a) => a.kind === 'output' && a.modality === 'image')
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [assets]
  )

  const runMap = useMemo(() => {
    const map = new Map<string, (typeof runs)[number]>()
    for (const r of runs) map.set(r.id, r)
    return map
  }, [runs])

  const generating = isRunning && activeStudio === 'image'

  const { containerRef, contentRef } = useAutoScrollToBottom({
    resetDeps: [activeProject?.id, imageOutputs.length, generating],
    stickDeps: [feedLayout]
  })

  return (
    <div ref={containerRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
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
        <div ref={contentRef} className="space-y-5">
          {imageOutputs.length === 0 && !generating ? (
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
            <>
              {imageOutputs.length > 0 && (
                <div
                  className={
                    feedLayout === 'list'
                      ? 'flex flex-col gap-4 max-w-3xl mx-auto'
                      : feedLayout === 'mosaic'
                        ? 'columns-1 sm:columns-2 lg:columns-3 gap-4'
                        : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'
                  }
                >
              {imageOutputs.map((asset) => {
                const run = asset.sourceRunId ? runMap.get(asset.sourceRunId) : undefined
                const prompts = resolveGenerationPrompts(asset, run)
                return (
                  <div
                    key={asset.id}
                    className={`group rounded-xl border overflow-hidden flex flex-col ${
                      feedLayout === 'mosaic' ? 'break-inside-avoid mb-4' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)'
                    }}
                  >
                    {/* Image Canvas */}
                    <div
                      role="button"
                      tabIndex={0}
                      className={`relative overflow-hidden cursor-pointer ${
                        feedLayout === 'gallery'
                          ? 'aspect-square'
                          : feedLayout === 'list'
                            ? 'flex items-center justify-center'
                            : ''
                      }`}
                      style={{ backgroundColor: 'var(--bg-input)' }}
                      onClick={() => setLightboxAsset(asset)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          setLightboxAsset(asset)
                        }
                      }}
                    >
                      <img
                        src={asset.url}
                        alt={asset.filename}
                        className={
                          feedLayout === 'gallery'
                            ? 'w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]'
                            : feedLayout === 'list'
                              ? 'w-full max-h-[460px] object-contain block'
                              : 'w-full h-auto block transition-transform duration-200 group-hover:scale-[1.02]'
                        }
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

                    {/* Metadata & Actions (collapsed by default) */}
                    <div className="px-3 py-2 space-y-2">
                      <div className="flex items-center justify-between gap-1.5">
                        {renamingId === asset.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                commitRename(asset)
                              } else if (e.key === 'Escape') {
                                e.preventDefault()
                                commitRename(asset, true)
                              }
                            }}
                            onBlur={() => commitRename(asset)}
                            className="min-w-0 flex-1 text-xs font-mono px-1.5 py-0.5 rounded border outline-none"
                            style={{
                              backgroundColor: 'var(--bg-input)',
                              borderColor: 'var(--accent-border)',
                              color: 'var(--text-primary)'
                            }}
                          />
                        ) : (
                          <span
                            className="text-xs font-medium truncate min-w-0 flex-1"
                            style={{ color: 'var(--text-primary)' }}
                            title={asset.filename}
                          >
                            {asset.filename}
                          </span>
                        )}
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            title="Rename file"
                            onClick={() => {
                              renameHandledRef.current = false
                              setRenamingId(asset.id)
                              setRenameDraft(asset.filename)
                            }}
                            className="p-1 rounded hover:opacity-80 cursor-pointer"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleExpanded(asset.id)}
                            className="flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] font-medium cursor-pointer"
                            style={{
                              color: expandedIds.has(asset.id)
                                ? 'var(--accent-sky)'
                                : 'var(--text-secondary)',
                              backgroundColor: expandedIds.has(asset.id)
                                ? 'var(--accent-soft)'
                                : 'transparent'
                            }}
                            title={expandedIds.has(asset.id) ? 'Hide details' : 'Show details'}
                          >
                            <span>Details</span>
                            {expandedIds.has(asset.id) ? (
                              <ChevronUp className="w-3 h-3" />
                            ) : (
                              <ChevronDown className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      {expandedIds.has(asset.id) && (
                        <div className="space-y-2 pt-1.5 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                          {asset.subfolder && (
                            <span
                              className="inline-block text-[10px] font-mono px-1.5 py-0.5 rounded"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                color: 'var(--text-muted)'
                              }}
                            >
                              outputs/{asset.subfolder}
                            </span>
                          )}
                          {prompts.hasAny && <PromptRecoveryBlock {...prompts} compact />}
                          <div className="flex items-center gap-1.5 pt-0.5">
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
                      )}
                    </div>
                  </div>
                )
              })}
                </div>
              )}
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
            </>
          )}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxAsset && (() => {
        const lightboxRun = lightboxAsset.sourceRunId ? runMap.get(lightboxAsset.sourceRunId) : undefined
        const lightboxPrompts = resolveGenerationPrompts(lightboxAsset, lightboxRun)
        return (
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
                {lightboxPrompts.originalPrompt && (
                  <button
                    type="button"
                    onClick={() => {
                      reusePrompt(lightboxPrompts.originalPrompt, 'original prompt')
                      setLightboxAsset(null)
                    }}
                    className="flex items-center gap-1 px-2.5 py-1 rounded text-xs font-medium border cursor-pointer"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      borderColor: 'var(--accent-border)',
                      color: 'var(--accent-sky)'
                    }}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reuse Prompt
                  </button>
                )}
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
                className="max-w-full max-h-[68vh] object-contain rounded-lg"
              />
            </div>
            {lightboxPrompts.hasAny && (
              <div
                className="px-4 py-3 border-t max-h-44 overflow-y-auto"
                style={{
                  borderColor: 'var(--border-subtle)',
                  backgroundColor: 'var(--bg-surface)'
                }}
              >
                <PromptRecoveryBlock
                  {...lightboxPrompts}
                  compact
                  onReuse={(text, label) => {
                    reusePrompt(text, label)
                    setLightboxAsset(null)
                  }}
                />
              </div>
            )}
          </div>
        </div>
        )
      })()}
    </div>
  )
}
