import { useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronUp, ExternalLink, FastForward, Film, Loader2, Pencil, Plus, Save, Video, X } from 'lucide-react'
import type { AssetRef } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'
import { useAutoScrollToBottom } from '../../hooks/useAutoScrollToBottom'

export function VideoStudio() {
  const activeProject = useAppStore((s) => s.activeProject)
  const assets = useAppStore((s) => s.assets)
  const runs = useAppStore((s) => s.runs)
  const feedLayout = useAppStore((s) => s.feedLayout)

  const attachInput = useAppStore((s) => s.attachInput)
  const updateVideoParams = useAppStore((s) => s.updateVideoParams)
  const cancelRun = useAppStore((s) => s.cancelRun)
  const pushToast = useAppStore((s) => s.pushToast)
  const promoteOutputToReference = useAppStore((s) => s.promoteOutputToReference)
  const revealAsset = useAppStore((s) => s.revealAsset)
  const renameAsset = useAppStore((s) => s.renameAsset)

  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set())
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const renameHandledRef = useRef(false)

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const videoRuns = useMemo(
    () =>
      runs
        .filter((r) => r.studioMode === 'video')
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [runs]
  )

  const videoAssets = useMemo(
    () =>
      assets
        .filter((a) => a.kind === 'output' && a.modality === 'video')
        .slice()
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [assets]
  )

  const assetMap = useMemo(() => {
    const map = new Map<string, AssetRef>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const runByAssetId = useMemo(() => {
    const map = new Map<string, (typeof videoRuns)[number]>()
    for (const r of videoRuns) {
      for (const outId of r.outputAssetIds) {
        if (!map.has(outId)) map.set(outId, r)
      }
    }
    return map
  }, [videoRuns])

  const handleExtendVideo = (asset: AssetRef) => {
    attachInput(asset)
    updateVideoParams({ mode: 'extend', extendFromAssetId: asset.id })
    pushToast(
      'info',
      `Extending from ${asset.filename} (continuation source, not a reference). Describe what happens next.`
    )
  }

  const activeJobs = videoRuns.filter(
    (r) => r.status === 'queued' || r.status === 'running' || r.status === 'polling' || r.status === 'retrying'
  )

  const { containerRef, contentRef } = useAutoScrollToBottom({
    resetDeps: [activeProject?.id, videoAssets.length, activeJobs.length],
    stickDeps: [feedLayout]
  })

  return (
    <div ref={containerRef} className="flex-1 min-h-0 overflow-y-auto px-6 py-4">
      {!activeProject ? (
        <div className="h-full flex flex-col items-center justify-center text-center gap-2">
          <Video className="w-10 h-10" style={{ color: 'var(--status-streaming)' }} />
          <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>
            Video Generation Studio
          </h2>
          <p className="text-xs max-w-md" style={{ color: 'var(--text-muted)' }}>
            Open a project folder to generate 4–30s 720p MP4 clips with native synchronized audio
            using Muse Video 2.0.
          </p>
        </div>
      ) : (
        <div
          ref={contentRef}
          className={feedLayout === 'list' ? 'max-w-4xl mx-auto space-y-5' : 'space-y-5'}
        >
          {/* Completed Video Outputs */}
          {videoAssets.length === 0 && activeJobs.length === 0 ? (
            <div className="h-[58vh] flex flex-col items-center justify-center text-center gap-2">
              <Film className="w-10 h-10" style={{ color: 'var(--text-muted)' }} />
              <h3 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                No generated videos yet
              </h3>
              <p className="text-xs max-w-sm" style={{ color: 'var(--text-muted)' }}>
                Describe a scene (optionally attach a reference image or video from the sidebar) and
                press <strong>Run</strong> to submit an async video generation job.
              </p>
            </div>
          ) : (
            <>
              {videoAssets.length > 0 && (
                <div
                  className={
                    feedLayout === 'list'
                      ? 'flex flex-col gap-4'
                      : feedLayout === 'mosaic'
                        ? 'columns-1 sm:columns-2 gap-4'
                        : 'grid grid-cols-1 sm:grid-cols-2 gap-4'
                  }
                >
              {videoAssets.map((asset) => {
                const run =
                  runByAssetId.get(asset.id) ??
                  (asset.sourceRunId ? videoRuns.find((r) => r.id === asset.sourceRunId) : undefined)
                const inputAssets = (run?.inputAssetIds ?? [])
                  .map((id) => assetMap.get(id))
                  .filter((a): a is AssetRef => Boolean(a))

                return (
                  <div
                    key={asset.id}
                    className={`rounded-xl border overflow-hidden flex flex-col ${
                      feedLayout === 'mosaic' ? 'break-inside-avoid mb-4' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)'
                    }}
                  >
                    <div
                      className={`bg-black flex items-center justify-center overflow-hidden ${
                        feedLayout === 'gallery' ? 'aspect-video' : ''
                      }`}
                    >
                      <video
                        src={asset.url}
                        controls
                        preload="metadata"
                        className={
                          feedLayout === 'gallery'
                            ? 'w-full h-full object-cover'
                            : feedLayout === 'mosaic'
                              ? 'w-full h-auto block'
                              : 'w-full max-h-[420px]'
                        }
                      />
                    </div>
                    <div className="px-3.5 py-2.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          {renamingId === asset.id ? (
                            <input
                              type="text"
                              autoFocus
                              value={renameDraft}
                              onChange={(e) => setRenameDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  if (renameHandledRef.current) return
                                  renameHandledRef.current = true
                                  const next = renameDraft.trim()
                                  setRenamingId(null)
                                  if (next && next !== asset.filename) {
                                    void renameAsset(asset.id, next)
                                  }
                                } else if (e.key === 'Escape') {
                                  e.preventDefault()
                                  renameHandledRef.current = true
                                  setRenamingId(null)
                                }
                              }}
                              onBlur={() => {
                                if (renameHandledRef.current) return
                                renameHandledRef.current = true
                                const next = renameDraft.trim()
                                setRenamingId(null)
                                if (next && next !== asset.filename) {
                                  void renameAsset(asset.id, next)
                                }
                              }}
                              className="min-w-0 flex-1 text-xs font-mono px-1.5 py-0.5 rounded border outline-none"
                              style={{
                                backgroundColor: 'var(--bg-input)',
                                borderColor: 'var(--accent-border)',
                                color: 'var(--text-primary)'
                              }}
                            />
                          ) : (
                            <span
                              className="text-xs font-semibold truncate"
                              style={{ color: 'var(--text-primary)' }}
                              title={asset.filename}
                            >
                              {asset.filename}
                            </span>
                          )}
                          {asset.metadata?.durationSec !== undefined && (
                            <span
                              className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              {asset.metadata.durationSec}s
                            </span>
                          )}
                          {run?.costUsd !== undefined && (
                            <span
                              className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0"
                              style={{
                                backgroundColor: 'var(--status-success-soft)',
                                color: 'var(--status-success)'
                              }}
                            >
                              ${run.costUsd.toFixed(2)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            title="Extend this video"
                            onClick={() => handleExtendVideo(asset)}
                            className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium border cursor-pointer hover:opacity-90 mr-1"
                            style={{
                              backgroundColor: 'var(--accent-soft)',
                              borderColor: 'var(--accent-border)',
                              color: 'var(--accent-sky)'
                            }}
                          >
                            <FastForward className="w-3 h-3" />
                            Extend
                          </button>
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
                        <div className="space-y-2.5 pt-2 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
                          {(asset.metadata?.prompt ?? run?.prompt) && (
                            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                              {asset.metadata?.prompt ?? run?.prompt}
                            </p>
                          )}
                          {inputAssets.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                Inputs:
                              </span>
                              {inputAssets.map((inp) => (
                                <span
                                  key={inp.id}
                                  className="text-[10px] px-1.5 py-0.5 rounded border"
                                  style={{
                                    backgroundColor: 'var(--bg-elevated)',
                                    borderColor: 'var(--border-subtle)',
                                    color: 'var(--text-secondary)'
                                  }}
                                >
                                  {inp.filename}
                                </span>
                              ))}
                            </div>
                          )}
                          <div className="flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => attachInput(asset)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium border cursor-pointer"
                              style={{
                                backgroundColor: 'var(--accent-soft)',
                                borderColor: 'var(--accent-border)',
                                color: 'var(--accent-sky)'
                              }}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Use as Input
                            </button>
                            <button
                              type="button"
                              onClick={() => void promoteOutputToReference(asset.id)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs border cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              <Save className="w-3.5 h-3.5" />
                              Save to References
                            </button>
                            <button
                              type="button"
                              onClick={() => void revealAsset(asset.id)}
                              className="flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs border cursor-pointer"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-subtle)',
                                color: 'var(--text-secondary)'
                              }}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Reveal in Folder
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

              {/* Active Async Jobs (bottom of feed where next delivery lands) */}
              {activeJobs.length > 0 && (
                <div className="space-y-2">
                  <h3
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    Active Video Jobs ({activeJobs.length})
                  </h3>
                  {activeJobs.map((job) => (
                    <div
                      key={job.id}
                      className="rounded-xl border p-4 space-y-2.5"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--accent-border)'
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Loader2
                            className="w-4 h-4 animate-spin"
                            style={{ color: 'var(--status-streaming)' }}
                          />
                          <span className="text-xs font-semibold capitalize" style={{ color: 'var(--text-primary)' }}>
                            {job.status}
                          </span>
                          <span className="text-[11px] font-mono" style={{ color: 'var(--text-muted)' }}>
                            {job.modelId}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          {job.progress !== undefined && (
                            <span
                              className="text-xs font-mono tabular-nums"
                              style={{ color: 'var(--accent-sky)' }}
                            >
                              {Math.round(job.progress)}%
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void cancelRun(job.id)}
                            className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border cursor-pointer hover:opacity-80"
                            style={{
                              backgroundColor: 'var(--bg-elevated)',
                              borderColor: 'var(--border-subtle)',
                              color: 'var(--text-secondary)'
                            }}
                            title="Cancel video job"
                          >
                            <X className="w-3 h-3" />
                            Cancel
                          </button>
                        </div>
                      </div>
                      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                        {job.prompt}
                      </p>
                      <div
                        className="h-1.5 w-full rounded-full overflow-hidden"
                        style={{ backgroundColor: 'var(--bg-elevated)' }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-300"
                          style={{
                            width: `${Math.max(8, job.progress ?? 20)}%`,
                            backgroundColor: 'var(--accent-sky)'
                          }}
                        />
                      </div>
                      {job.remoteJobId && (
                        <div className="text-[10px] font-mono" style={{ color: 'var(--text-muted)' }}>
                          Job ID: {job.remoteJobId}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
