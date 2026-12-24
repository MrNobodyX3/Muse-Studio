import { useMemo, useState, type KeyboardEvent } from 'react'
import {
  ArrowRight,
  FileAudio,
  FileCode,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  Loader2,
  Paperclip,
  Scan,
  ShieldAlert,
  Square,
  X
} from 'lucide-react'
import { DEFAULT_SUBFOLDER_BY_STUDIO, getBuiltinModel } from '@shared/modelCatalog'
import type { AssetRef } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'

const PLACEHOLDER_BY_STUDIO = {
  reasoning: 'Ask Muse, analyze attached references/outputs, or write code... (Ctrl+Enter to run)',
  image: 'Describe the image to generate, or describe edits to attached image(s)... (Ctrl+Enter)',
  video: 'Describe the 4–30s video clip & audio to generate from prompt or attached media... (Ctrl+Enter)',
  voice: 'Optional instructions or select an audio input for batch transcription... (Ctrl+Enter)',
  segment: 'Enter comma-separated object prompts (e.g. "person, coffee cup, laptop")... (Ctrl+Enter)'
} as const

function ChipIcon({ asset }: { asset: AssetRef }) {
  if (asset.modality === 'image') {
    return (
      <img
        src={asset.url}
        alt={asset.filename}
        className="w-5 h-5 rounded object-cover shrink-0"
      />
    )
  }
  switch (asset.modality) {
    case 'video':
      return <FileVideo className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-streaming)' }} />
    case 'audio':
      return <FileAudio className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-warning)' }} />
    case 'pdf':
      return <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-error)' }} />
    case 'mask':
      return <Scan className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--status-streaming)' }} />
    default:
      return <FileCode className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
  }
}

export function Composer() {
  const activeProject = useAppStore((s) => s.activeProject)
  const activeStudio = useAppStore((s) => s.activeStudio)
  const prompt = useAppStore((s) => s.prompt)
  const attachedInputs = useAppStore((s) => s.attachedInputs)
  const subfolders = useAppStore((s) => s.subfolders)
  const activeSubfolder = useAppStore((s) => s.activeSubfolder)
  const selectedModelByStudio = useAppStore((s) => s.selectedModelByStudio)
  const models = useAppStore((s) => s.models)
  const imageParams = useAppStore((s) => s.imageParams)
  const videoParams = useAppStore((s) => s.videoParams)
  const isRunning = useAppStore((s) => s.isRunning)
  const monthly = useAppStore((s) => s.usageSummary.monthly)

  const setPrompt = useAppStore((s) => s.setPrompt)
  const detachInput = useAppStore((s) => s.detachInput)
  const clearAttachedInputs = useAppStore((s) => s.clearAttachedInputs)
  const setActiveSubfolder = useAppStore((s) => s.setActiveSubfolder)
  const createSubfolder = useAppStore((s) => s.createSubfolder)
  const importFilesDialog = useAppStore((s) => s.importFilesDialog)
  const executeRun = useAppStore((s) => s.executeRun)
  const cancelActiveRun = useAppStore((s) => s.cancelActiveRun)
  const setSelectedAssetId = useAppStore((s) => s.setSelectedAssetId)
  const setUsageDrawerOpen = useAppStore((s) => s.setUsageDrawerOpen)

  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')

  const activeModelId = selectedModelByStudio[activeStudio]
  const activeModel = useMemo(
    () => models.find((m) => m.id === activeModelId) ?? getBuiltinModel(activeModelId),
    [models, activeModelId]
  )

  const costEstimate = useMemo(() => {
    const p = activeModel?.pricing
    if (!p) return null
    if (p.unitType === 'image' && p.perImage) {
      const count = imageParams.count ?? 1
      return `~$${(count * p.perImage).toFixed(3)}`
    }
    if (p.unitType === 'video_second' && p.perVideoSecond) {
      const secs = videoParams.durationSeconds ?? 5
      return `~$${(secs * p.perVideoSecond).toFixed(2)}`
    }
    if (p.unitType === 'sam_image' && p.per1KSamImages) {
      return `~$${(p.per1KSamImages / 1000).toFixed(4)}/img`
    }
    if (p.unitType === 'audio_minute' && p.perAudioMinute) {
      return `$${p.perAudioMinute.toFixed(3)}/min`
    }
    if (p.unitType === 'tokens' && p.inputPer1MTokens !== undefined) {
      return `$${p.inputPer1MTokens}/$${p.outputPer1MTokens ?? 0} per 1M`
    }
    return null
  }, [activeModel, imageParams.count, videoParams.durationSeconds])

  const folderOptions = useMemo(() => {
    const set = new Set<string>(subfolders)
    set.add(DEFAULT_SUBFOLDER_BY_STUDIO[activeStudio])
    if (activeSubfolder) set.add(activeSubfolder)
    return Array.from(set).sort()
  }, [subfolders, activeStudio, activeSubfolder])

  const isBudgetBlocked = Boolean(monthly.limitExceeded)
  const canRun =
    Boolean(activeProject) &&
    !isRunning &&
    !isBudgetBlocked &&
    (prompt.trim().length > 0 || attachedInputs.length > 0)

  const handleRun = async () => {
    if (!canRun) return
    await executeRun()
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault()
      void handleRun()
    }
  }

  const handleAddSubfolder = async () => {
    const trimmed = newFolderName.trim()
    if (!trimmed) return
    await createSubfolder(trimmed)
    setActiveSubfolder(trimmed)
    setNewFolderName('')
    setCreatingFolder(false)
  }

  return (
    <div
      className="border-t px-4 py-3 space-y-2.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)'
      }}
    >
      {/* Attached Input Chips (References & Prior Outputs) */}
      {attachedInputs.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className="text-[10px] font-semibold uppercase tracking-wider mr-1"
            style={{ color: 'var(--text-muted)' }}
          >
            Inputs ({attachedInputs.length})
          </span>
          {attachedInputs.map((asset) => (
            <div
              key={asset.id}
              onClick={() => setSelectedAssetId(asset.id)}
              className="flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-md border text-[11px] max-w-[200px] cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor:
                  asset.kind === 'output' ? 'var(--accent-border)' : 'var(--border-subtle)',
                color: 'var(--text-primary)'
              }}
              title={`${asset.kind}: ${asset.relativePath}`}
            >
              <ChipIcon asset={asset} />
              <span className="truncate font-medium">{asset.filename}</span>
              <span
                className="text-[9px] uppercase px-1 rounded shrink-0"
                style={{
                  backgroundColor:
                    asset.kind === 'output' ? 'var(--accent-soft)' : 'var(--bg-hover)',
                  color:
                    asset.kind === 'output' ? 'var(--accent-sky)' : 'var(--text-muted)'
                }}
              >
                {asset.kind === 'output' ? 'out' : 'ref'}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  detachInput(asset.id)
                }}
                className="p-0.5 rounded hover:opacity-80 cursor-pointer shrink-0"
                style={{ color: 'var(--text-muted)' }}
                title="Remove input"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
          {attachedInputs.length > 1 && (
            <button
              type="button"
              onClick={clearAttachedInputs}
              className="text-[10px] px-1.5 py-0.5 rounded cursor-pointer hover:underline"
              style={{ color: 'var(--text-muted)' }}
            >
              Clear all
            </button>
          )}
        </div>
      )}

      {/* Local Budget Limit Blocked Banner */}
      {isBudgetBlocked && (
        <div
          className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--status-error-soft)',
            borderColor: 'var(--status-error)',
            color: 'var(--text-primary)'
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <ShieldAlert
              className="w-4 h-4 shrink-0"
              style={{ color: 'var(--status-error)' }}
            />
            <span className="text-[11px] leading-snug">
              <strong style={{ color: 'var(--status-error)' }}>
                Local monthly limit reached:
              </strong>{' '}
              API calls are blocked in Muse Studio (not a server-side API restriction).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setUsageDrawerOpen(true)}
            className="shrink-0 px-2.5 py-1 rounded-md text-[11px] font-semibold text-white cursor-pointer hover:opacity-90"
            style={{ backgroundColor: 'var(--status-error)' }}
          >
            Manage Limit
          </button>
        </div>
      )}

      {/* Main Prompt Input Box */}
      <div
        className="rounded-xl border transition-colors"
        style={{
          backgroundColor: 'var(--bg-input)',
          borderColor: 'var(--border-strong)'
        }}
      >
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={2}
          placeholder={
            activeProject
              ? PLACEHOLDER_BY_STUDIO[activeStudio]
              : 'Open a project folder first to run Muse models...'
          }
          disabled={!activeProject}
          className="w-full bg-transparent px-3.5 pt-2.5 pb-1.5 text-sm outline-none resize-none max-h-40"
          style={{ color: 'var(--text-primary)' }}
        />

        {/* Controls Footer */}
        <div
          className="flex items-center justify-between gap-2 px-2.5 pb-2 pt-1 border-t flex-wrap"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-2 flex-wrap">
            {/* Attach File Button */}
            <button
              type="button"
              disabled={!activeProject}
              onClick={() => void importFilesDialog()}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border cursor-pointer transition-colors disabled:opacity-40"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)'
              }}
              title="Import reference file into project"
            >
              <Paperclip className="w-3.5 h-3.5" />
              Attach
            </button>

            {/* Output Subfolder Selector */}
            <div className="flex items-center gap-1">
              <Folder className="w-3.5 h-3.5" style={{ color: 'var(--text-muted)' }} />
              <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                Save to:
              </span>
              <select
                value={activeSubfolder}
                onChange={(e) => setActiveSubfolder(e.target.value)}
                disabled={!activeProject}
                className="text-[11px] font-mono px-1.5 py-0.5 rounded border outline-none cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
              >
                {folderOptions.map((folder) => (
                  <option key={folder} value={folder}>
                    outputs/{folder}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!activeProject}
                onClick={() => setCreatingFolder((v) => !v)}
                className="p-1 rounded hover:opacity-80 cursor-pointer disabled:opacity-40"
                style={{ color: 'var(--text-secondary)' }}
                title="Create new output subfolder"
              >
                <FolderPlus className="w-3.5 h-3.5" />
              </button>
              {creatingFolder && (
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void handleAddSubfolder()
                      if (e.key === 'Escape') setCreatingFolder(false)
                    }}
                    placeholder="new-folder"
                    autoFocus
                    className="w-24 text-[11px] px-1.5 py-0.5 rounded border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddSubfolder()}
                    className="text-[10px] px-1.5 py-0.5 rounded text-white font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    Create
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Cost Estimate Badge */}
            {costEstimate && (
              <span
                className="text-[10px] font-mono tabular-nums px-2 py-0.5 rounded-full border"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}
                title="Estimated unit pricing for selected model"
              >
                {costEstimate}
              </span>
            )}

            {/* Run / Cancel Button */}
            {isRunning ? (
              <button
                type="button"
                onClick={() => void cancelActiveRun()}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--status-error)' }}
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <Square className="w-3 h-3 fill-current" />
                Cancel
              </button>
            ) : (
              <button
                type="button"
                disabled={!canRun}
                onClick={() => void handleRun()}
                title={
                  isBudgetBlocked
                    ? 'Blocked locally: monthly budget limit reached. Click Manage Limit to adjust.'
                    : undefined
                }
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                Run
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
