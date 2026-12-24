import { useMemo } from 'react'
import { ExternalLink, Film, Loader2, Plus, Save, Video } from 'lucide-react'
import type { AssetRef } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'

export function VideoStudio() {
  const activeProject = useAppStore((s) => s.activeProject)
  const assets = useAppStore((s) => s.assets)
  const runs = useAppStore((s) => s.runs)

  const attachInput = useAppStore((s) => s.attachInput)
  const promoteOutputToReference = useAppStore((s) => s.promoteOutputToReference)
  const revealAsset = useAppStore((s) => s.revealAsset)

  const videoRuns = useMemo(
    () =>
      runs
        .filter((r) => r.studioMode === 'video')
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [runs]
  )

  const videoAssets = useMemo(
    () =>
      assets
        .filter((a) => a.kind === 'output' && a.modality === 'video')
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [assets]
  )

  const assetMap = useMemo(() => {
    const map = new Map<string, AssetRef>()
    for (const a of assets) map.set(a.id, a)
    return map
  }, [assets])

  const activeJobs = videoRuns.filter(
    (r) => r.status === 'queued' || r.status === 'running' || r.status === 'polling' || r.status === 'retrying'
  )

  return (
    <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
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
        <div className="max-w-4xl mx-auto space-y-5">
          {/* Active Async Jobs */}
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
                    {job.progress !== undefined && (
                      <span
                        className="text-xs font-mono tabular-nums"
                        style={{ color: 'var(--accent-sky)' }}
                      >
                        {Math.round(job.progress)}%
                      </span>
                    )}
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
            <div className="space-y-4">
              {videoAssets.map((asset) => {
                const run = videoRuns.find(
                  (r) => r.id === asset.sourceRunId || r.outputAssetIds.includes(asset.id)
                )
                const inputAssets = (run?.inputAssetIds ?? [])
                  .map((id) => assetMap.get(id))
                  .filter((a): a is AssetRef => Boolean(a))

                return (
                  <div
                    key={asset.id}
                    className="rounded-xl border overflow-hidden"
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: 'var(--border-subtle)'
                    }}
                  >
                    <div className="bg-black flex items-center justify-center">
                      <video
                        src={asset.url}
                        controls
                        preload="metadata"
                        className="w-full max-h-[420px]"
                      />
                    </div>
                    <div className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                              {asset.filename}
                            </span>
                            {asset.metadata?.durationSec !== undefined && (
                              <span
                                className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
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
                                className="text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded"
                                style={{
                                  backgroundColor: 'var(--status-success-soft)',
                                  color: 'var(--status-success)'
                                }}
                              >
                                ${run.costUsd.toFixed(2)}
                              </span>
                            )}
                          </div>
                          {(asset.metadata?.prompt ?? run?.prompt) && (
                            <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                              {asset.metadata?.prompt ?? run?.prompt}
                            </p>
                          )}
                          {inputAssets.length > 0 && (
                            <div className="flex items-center gap-1.5 flex-wrap pt-1">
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
                        </div>
                      </div>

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
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
