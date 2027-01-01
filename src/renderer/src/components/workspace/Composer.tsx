import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowRight,
  FileAudio,
  FileCode,
  FileCode2,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  Loader2,
  Paperclip,
  Scan,
  ShieldAlert,
  Sparkles,
  Square,
  X
} from 'lucide-react'
import { getPromptRefinerIdForStudio } from '@shared/internalPrompts'
import { DEFAULT_SUBFOLDER_BY_STUDIO, getBuiltinModel } from '@shared/modelCatalog'
import type { AssetRef } from '@shared/types'
import {
  computeVideoReferenceTags,
  removeAllReferencesFromPrompt,
  removeReferenceFromPrompt
} from '@shared/videoReferenceTags'
import { estimatePreRunCost } from '../../../../shared/costEstimate'
import { useAppStore } from '../../store/useAppStore'
import { InfoTooltip } from '../common/InfoTooltip'
import { VideoThumbnail } from '../common/VideoThumbnail'
import { requestFocusInternalPrompt } from '../settings/InternalPromptsModal'
import { PromptTokenEditor, type PromptTokenEditorHandle } from './PromptTokenEditor'

const PLACEHOLDER_BY_STUDIO = {
  reasoning: 'Ask Muse, analyze attached references/outputs, or write code... (Ctrl+Enter to run)',
  image: 'Describe the image to generate, or describe edits to attached image(s)... (Ctrl+Enter)',
  video: 'Describe the 4–30s video clip & audio to generate from prompt or attached media... (Ctrl+Enter)',
  voice: 'Optional instructions or select an audio input for batch transcription... (Ctrl+Enter)',
  segment: 'Enter comma-separated object prompts (e.g. "person, coffee cup, laptop")... (Ctrl+Enter)',
  mixed: 'Chat with Muse Spark — ask questions or generate images, video, and audio inline... (Ctrl+Enter)'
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
  if (asset.modality === 'video') {
    return (
      <VideoThumbnail
        src={asset.url}
        cacheKey={asset.sha256 || asset.url}
        alt={asset.filename}
        className="w-5 h-5 rounded object-cover shrink-0"
        iconClassName="w-3.5 h-3.5 shrink-0"
      />
    )
  }
  switch (asset.modality) {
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
  const assets = useAppStore((s) => s.assets)
  const attachedInputs = useAppStore((s) => s.attachedInputs)
  const subfolders = useAppStore((s) => s.subfolders)
  const activeSubfolder = useAppStore((s) => s.activeSubfolder)
  const subfolderManuallyOverridden = useAppStore((s) => s.subfolderManuallyOverridden)
  const selectedModelByStudio = useAppStore((s) => s.selectedModelByStudio)
  const models = useAppStore((s) => s.models)
  const imageParams = useAppStore((s) => s.imageParams)
  const videoParams = useAppStore((s) => s.videoParams)
  const segmentParams = useAppStore((s) => s.segmentParams)
  const voiceParams = useAppStore((s) => s.voiceParams)
  const isRunning = useAppStore((s) => s.isRunning)
  const monthly = useAppStore((s) => s.usageSummary.monthly)
  const promptWithReasoningEnabled = useAppStore((s) => s.promptWithReasoningEnabled)
  const promptReasoningModelId = useAppStore((s) => s.promptReasoningModelId)

  const setPrompt = useAppStore((s) => s.setPrompt)
  const setPromptWithReasoningEnabled = useAppStore((s) => s.setPromptWithReasoningEnabled)
  const setPromptReasoningModelId = useAppStore((s) => s.setPromptReasoningModelId)
  const attachInput = useAppStore((s) => s.attachInput)
  const detachInput = useAppStore((s) => s.detachInput)
  const clearAttachedInputs = useAppStore((s) => s.clearAttachedInputs)
  const updateVideoParams = useAppStore((s) => s.updateVideoParams)
  const setActiveSubfolder = useAppStore((s) => s.setActiveSubfolder)
  const createSubfolder = useAppStore((s) => s.createSubfolder)
  const importFilesDialog = useAppStore((s) => s.importFilesDialog)
  const executeRun = useAppStore((s) => s.executeRun)
  const cancelActiveRun = useAppStore((s) => s.cancelActiveRun)
  const setSelectedAssetId = useAppStore((s) => s.setSelectedAssetId)
  const setUsageDrawerOpen = useAppStore((s) => s.setUsageDrawerOpen)
  const setInternalPromptsModalOpen = useAppStore((s) => s.setInternalPromptsModalOpen)

  const [creatingFolder, setCreatingFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')
  const [editingFolder, setEditingFolder] = useState(false)
  const [mentionState, setMentionState] = useState<{
    start: number
    end: number
    query: string
  } | null>(null)
  const [mentionIndex, setMentionIndex] = useState(0)
  const editorRef = useRef<PromptTokenEditorHandle | null>(null)
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
    }
  }, [])

  useEffect(() => {
    const handleFocusComposer = () => {
      requestAnimationFrame(() => {
        const el = editorRef.current
        if (!el) return
        el.focus()
        const len = useAppStore.getState().prompt.length
        el.setSelectionRange(len, len)
        el.scrollIntoView({ block: 'nearest' })
      })
    }
    window.addEventListener('muse:focus-composer', handleFocusComposer)
    return () => window.removeEventListener('muse:focus-composer', handleFocusComposer)
  }, [])

  const activeModelId = selectedModelByStudio[activeStudio]
  const activeModel = useMemo(
    () => models.find((m) => m.id === activeModelId) ?? getBuiltinModel(activeModelId),
    [models, activeModelId]
  )

  const showPromptWithReasoning =
    activeStudio !== 'reasoning' && activeModel?.capability !== 'reasoning'

  const reasoningModels = useMemo(
    () => models.filter((m) => m.capability === 'reasoning' && m.availableInApi !== false),
    [models]
  )

  const effectiveReasoningModelId = useMemo(() => {
    if (reasoningModels.some((m) => m.id === promptReasoningModelId)) {
      return promptReasoningModelId
    }
    return reasoningModels[0]?.id ?? promptReasoningModelId
  }, [reasoningModels, promptReasoningModelId])

  const refinementModel = useMemo(
    () =>
      models.find((m) => m.id === effectiveReasoningModelId) ??
      getBuiltinModel(effectiveReasoningModelId),
    [models, effectiveReasoningModelId]
  )

  const isPromptCostSensitive =
    activeStudio === 'reasoning' ||
    activeStudio === 'mixed' ||
    (showPromptWithReasoning && promptWithReasoningEnabled)
  const costPromptText = isPromptCostSensitive ? prompt : ''

  const costEstimate = useMemo(
    () =>
      estimatePreRunCost({
        model: activeModel,
        studioMode: activeStudio,
        attachedInputs,
        videoParams,
        imageParams,
        segmentParams,
        voiceParams,
        promptText: costPromptText,
        promptWithReasoning: showPromptWithReasoning && promptWithReasoningEnabled,
        refinementModel
      }),
    [
      activeModel,
      activeStudio,
      attachedInputs,
      videoParams,
      imageParams,
      segmentParams,
      voiceParams,
      costPromptText,
      showPromptWithReasoning,
      promptWithReasoningEnabled,
      refinementModel
    ]
  )

  const folderOptions = useMemo(() => {
    const resolvedStudio = activeModel?.studioMode ?? activeStudio
    const set = new Set<string>(subfolders)
    set.add(DEFAULT_SUBFOLDER_BY_STUDIO[resolvedStudio])
    if (activeSubfolder) set.add(activeSubfolder)
    return Array.from(set).sort()
  }, [subfolders, activeStudio, activeModel, activeSubfolder])

  const defaultModelFolder = DEFAULT_SUBFOLDER_BY_STUDIO[activeModel?.studioMode ?? activeStudio]
  const displayedFolder = activeSubfolder || defaultModelFolder
  const isCustomFolder = subfolderManuallyOverridden && displayedFolder !== defaultModelFolder

  const isVideoExtendMode = activeStudio === 'video' && videoParams.mode === 'extend'
  const extendSourceAsset = useMemo(() => {
    if (!isVideoExtendMode) return null
    if (videoParams.extendFromAssetId) {
      const explicit = attachedInputs.find((a) => a.id === videoParams.extendFromAssetId)
      if (explicit) return explicit
    }
    return attachedInputs.find((a) => a.modality === 'video') ?? null
  }, [isVideoExtendMode, videoParams.extendFromAssetId, attachedInputs])

  const videoReferenceTags = useMemo(
    () =>
      activeStudio === 'video'
        ? computeVideoReferenceTags(attachedInputs, extendSourceAsset?.id)
        : new Map<string, string>(),
    [activeStudio, attachedInputs, extendSourceAsset?.id]
  )

  const tagToAsset = useMemo(() => {
    const map = new Map<string, AssetRef>()
    if (activeStudio !== 'video') return map
    for (const asset of attachedInputs) {
      const tag = videoReferenceTags.get(asset.id)
      if (tag) map.set(tag, asset)
    }
    return map
  }, [activeStudio, attachedInputs, videoReferenceTags])

  const handleDetachInput = (assetId: string) => {
    setMentionState(null)
    if (activeStudio === 'video') {
      const nextPrompt = removeReferenceFromPrompt(
        prompt,
        assetId,
        attachedInputs,
        extendSourceAsset?.id
      )
      if (nextPrompt !== prompt) {
        setPrompt(nextPrompt)
      }
    }
    detachInput(assetId)
    if (isVideoExtendMode && extendSourceAsset?.id === assetId) {
      updateVideoParams({ mode: 'generate', extendFromAssetId: undefined })
    }
  }

  const handleClearAllInputs = () => {
    setMentionState(null)
    if (activeStudio === 'video') {
      const nextPrompt = removeAllReferencesFromPrompt(
        prompt,
        attachedInputs,
        extendSourceAsset?.id
      )
      if (nextPrompt !== prompt) {
        setPrompt(nextPrompt)
      }
    }
    clearAttachedInputs()
    if (isVideoExtendMode) {
      updateVideoParams({ mode: 'generate', extendFromAssetId: undefined })
    }
  }

  const isBudgetBlocked = Boolean(monthly.limitExceeded)
  const canRun =
    Boolean(activeProject) &&
    !isRunning &&
    !isBudgetBlocked &&
    (prompt.trim().length > 0 || attachedInputs.length > 0)

  const filteredMentionAssets = useMemo(() => {
    if (!mentionState) return []
    const q = mentionState.query.trim().toLowerCase()
    const list = q
      ? assets.filter(
          (a) =>
            a.filename.toLowerCase().includes(q) || a.relativePath.toLowerCase().includes(q)
        )
      : assets
    return list.slice(0, 8)
  }, [assets, mentionState])

  const detectMention = (value: string, cursor: number | null) => {
    if (cursor === null || cursor < 0) return null
    const beforeCursor = value.slice(0, cursor)
    const match = beforeCursor.match(/(?:^|\s)@([^\s@]*)$/)
    if (!match) return null
    const query = match[1] ?? ''
    const start = cursor - query.length - 1
    return { start, end: cursor, query }
  }

  const updateMentionFromInput = (value: string, cursor: number | null) => {
    const detected = detectMention(value, cursor)
    setMentionState(detected)
    setMentionIndex(0)
  }

  const insertTextAtCursor = (snippet: string) => {
    const el = editorRef.current
    const range = el?.getSelectionRange() ?? { start: prompt.length, end: prompt.length }
    const start = range.start
    const end = range.end
    const prefix = start > 0 && !/\s$/.test(prompt.slice(0, start)) ? ' ' : ''
    const insertion = `${prefix}${snippet}`
    const nextPrompt = prompt.slice(0, start) + insertion + prompt.slice(end)
    const nextCursor = start + insertion.length
    setPrompt(nextPrompt)
    requestAnimationFrame(() => {
      const target = editorRef.current
      if (target) {
        target.focus()
        target.setSelectionRange(nextCursor, nextCursor)
      }
    })
  }

  const selectMentionAsset = (asset: AssetRef) => {
    if (!mentionState) return
    const alreadyAttached = attachedInputs.some((a) => a.id === asset.id)
    const nextInputs = alreadyAttached ? attachedInputs : [...attachedInputs, asset]

    if (!alreadyAttached) {
      attachInput(asset)
    }

    let insertion = ''
    if (activeStudio === 'video') {
      const nextExtendId =
        isVideoExtendMode && !extendSourceAsset && asset.modality === 'video'
          ? asset.id
          : extendSourceAsset?.id
      const tag = computeVideoReferenceTags(nextInputs, nextExtendId).get(asset.id)
      if (tag) {
        insertion = `${tag} `
      }
    }

    const before = prompt.slice(0, mentionState.start)
    const after = prompt.slice(mentionState.end)
    const trimmedAfter = !insertion && before.endsWith(' ') && after.startsWith(' ') ? after.slice(1) : after
    const nextPrompt = before + insertion + trimmedAfter
    const nextCursor = mentionState.start + insertion.length

    setPrompt(nextPrompt)
    setMentionState(null)
    setMentionIndex(0)

    requestAnimationFrame(() => {
      const el = editorRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(nextCursor, nextCursor)
      }
    })
  }

  const handleRun = async () => {
    if (!canRun) return
    setMentionState(null)
    await executeRun()
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (mentionState && filteredMentionAssets.length > 0 && !(e.ctrlKey || e.metaKey)) {
      if (e.key === 'ArrowDown') {
        e.preventDefault()
        setMentionIndex((i) => (i + 1) % filteredMentionAssets.length)
        return
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault()
        setMentionIndex(
          (i) => (i - 1 + filteredMentionAssets.length) % filteredMentionAssets.length
        )
        return
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault()
        const picked = filteredMentionAssets[mentionIndex] ?? filteredMentionAssets[0]
        if (picked) selectMentionAsset(picked)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        setMentionState(null)
        return
      }
    } else if (mentionState && e.key === 'Escape') {
      e.preventDefault()
      setMentionState(null)
      return
    }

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
    setEditingFolder(false)
  }

  return (
    <div
      className="border-t px-4 py-3 space-y-2.5"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border-subtle)'
      }}
    >
      {/* Video Extend Mode Banner */}
      {isVideoExtendMode && extendSourceAsset && (
        <div
          className="flex items-center justify-between gap-3 rounded-lg border px-3 py-1.5 text-xs"
          style={{
            backgroundColor: 'var(--accent-soft)',
            borderColor: 'var(--accent-border)',
            color: 'var(--text-primary)'
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <FileVideo className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-sky)' }} />
            <span className="truncate text-[11px]">
              <strong style={{ color: 'var(--accent-sky)' }}>Extend Mode:</strong> Extending from{' '}
              <span className="font-mono font-semibold">{extendSourceAsset.filename}</span> · sent as{' '}
              <code className="font-mono">previous_video</code>, not a reference
            </span>
          </div>
          <button
            type="button"
            onClick={() => updateVideoParams({ mode: 'generate', extendFromAssetId: undefined })}
            className="shrink-0 px-2 py-0.5 rounded border text-[11px] font-medium cursor-pointer hover:opacity-90"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-secondary)'
            }}
          >
            Use as Reference
          </button>
        </div>
      )}

      {/* Attached Input Chips (References & Prior Outputs) */}
      {attachedInputs.length > 0 && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className="text-[10px] font-semibold uppercase tracking-wider mr-1"
            style={{ color: 'var(--text-muted)' }}
          >
            Inputs ({attachedInputs.length})
          </span>
          {attachedInputs.map((asset) => {
            const isExtendSource = isVideoExtendMode && extendSourceAsset?.id === asset.id
            return (
              <div
                key={asset.id}
                onClick={() => setSelectedAssetId(asset.id)}
                className="flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-md border text-[11px] max-w-[240px] cursor-pointer"
                style={{
                  backgroundColor: isExtendSource ? 'var(--accent-soft)' : 'var(--bg-elevated)',
                  borderColor:
                    isExtendSource || asset.kind === 'output'
                      ? 'var(--accent-border)'
                      : 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
                title={
                  isExtendSource
                    ? 'Sent as previous_video (continuation source, not a reference)'
                    : `${asset.kind}: ${asset.relativePath}`
                }
              >
                <ChipIcon asset={asset} />
                <span className="truncate font-medium">{asset.filename}</span>
                {isExtendSource ? (
                  <span
                    className="text-[9px] uppercase font-semibold px-1 rounded shrink-0"
                    style={{
                      backgroundColor: 'var(--accent-primary)',
                      color: '#ffffff'
                    }}
                  >
                    Extend Source
                  </span>
                ) : activeStudio === 'video' ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      const tag = videoReferenceTags.get(asset.id)
                      if (tag) insertTextAtCursor(`${tag} `)
                    }}
                    className="text-[9px] font-mono font-semibold px-1 rounded shrink-0 cursor-pointer hover:opacity-85"
                    style={{
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent-sky)'
                    }}
                    title={`Click to insert ${videoReferenceTags.get(asset.id) ?? 'reference tag'} into prompt`}
                  >
                    {videoReferenceTags.get(asset.id) ?? 'Ref'}
                  </button>
                ) : (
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
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleDetachInput(asset.id)
                  }}
                  className="p-0.5 rounded hover:opacity-80 cursor-pointer shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                  title={isExtendSource ? 'Remove extend source & exit Extend mode' : 'Remove input'}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )
          })}
          {attachedInputs.length > 1 && (
            <button
              type="button"
              onClick={handleClearAllInputs}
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

      {/* Main Prompt Input Box + @Mention Autocomplete */}
      <div className="relative">
        {mentionState && activeProject && (
          <div
            onMouseDown={(e) => e.preventDefault()}
            className="absolute bottom-full left-0 mb-1.5 z-50 w-full max-w-md rounded-xl border overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-lg)'
            }}
            role="listbox"
            aria-label="Project asset mentions"
          >
            <div
              className="px-3 py-1.5 border-b flex items-center justify-between text-xs"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-muted)'
              }}
            >
              <span>Attach &amp; reference project asset</span>
              <span className="font-mono text-[11px]">↑↓ · Enter/Tab · Esc</span>
            </div>
            {filteredMentionAssets.length === 0 ? (
              <div className="px-3 py-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                No matching project assets{mentionState.query ? ` for "@${mentionState.query}"` : ''}.
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto py-1">
                {filteredMentionAssets.map((asset, idx) => {
                  const active = idx === mentionIndex
                  const alreadyAttached = attachedInputs.some((a) => a.id === asset.id)
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseDown={(e) => {
                        e.preventDefault()
                        selectMentionAsset(asset)
                      }}
                      onMouseEnter={() => setMentionIndex(idx)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                        color: 'var(--text-primary)'
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <ChipIcon asset={asset} />
                        <span className="text-xs font-medium truncate">{asset.filename}</span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {alreadyAttached && (
                          <span
                            className="text-[11px] px-1.5 py-0.5 rounded font-medium"
                            style={{
                              backgroundColor: 'var(--accent-soft)',
                              color: 'var(--accent-sky)'
                            }}
                          >
                            attached
                          </span>
                        )}
                        <span
                          className="text-[11px] font-mono"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {asset.subfolder ?? asset.modality}
                        </span>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        )}

        <div
          className="rounded-xl border transition-colors overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-input)',
            borderColor: 'var(--accent-border)'
          }}
        >
        {/* Prompt with Reasoning Model Toggle & Selector (non-reasoning, non-voice studios/models only) */}
        {showPromptWithReasoning && (
          <div
            className="flex items-center justify-between gap-2 px-3 py-1.5 border-b flex-wrap"
            style={{
              borderColor: 'var(--border-subtle)',
              backgroundColor: 'var(--bg-elevated)'
            }}
          >
            <div className="flex items-center gap-1.5 flex-wrap">
              <label
                className="flex items-center gap-2 text-xs font-medium cursor-pointer select-none"
                style={{ color: 'var(--text-secondary)' }}
              >
                <input
                  type="checkbox"
                  checked={promptWithReasoningEnabled}
                  onChange={(e) => setPromptWithReasoningEnabled(e.target.checked)}
                  disabled={!activeProject || isRunning}
                  className="cursor-pointer disabled:opacity-40"
                  style={{ accentColor: 'var(--accent-primary)' }}
                />
                <Sparkles className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-sky)' }} />
                <span>Prompt with reasoning model</span>
              </label>
              <InfoTooltip
                label="Prompt with reasoning model"
                text="First sends your prompt and attached inputs to the selected reasoning model to craft a clean, model-tailored prompt before running the target media model."
              />
              <button
                type="button"
                onClick={() => {
                  requestFocusInternalPrompt(getPromptRefinerIdForStudio(activeStudio))
                  setInternalPromptsModalOpen(true)
                }}
                className="ml-1 inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors hover:opacity-90 whitespace-nowrap"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--accent-border)',
                  color: 'var(--accent-sky)'
                }}
                title="View or customize the Prompt Refiner internal prompt"
              >
                <FileCode2 className="w-3 h-3 shrink-0" />
                <span>View &amp; Edit Internal Prompt</span>
              </button>
            </div>

            {promptWithReasoningEnabled && (
              <select
                value={effectiveReasoningModelId}
                onChange={(e) => setPromptReasoningModelId(e.target.value)}
                disabled={!activeProject || isRunning || reasoningModels.length === 0}
                aria-label="Reasoning model for prompt refinement"
                className="text-xs font-mono px-2.5 py-1 rounded border outline-none cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
              >
                {reasoningModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.id})
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        <PromptTokenEditor
          ref={editorRef}
          value={prompt}
          tagToAsset={tagToAsset}
          onChange={(nextValue, cursor) => {
            setPrompt(nextValue)
            updateMentionFromInput(nextValue, cursor)
          }}
          onCursorChange={(cursor) => updateMentionFromInput(prompt, cursor)}
          onRemoveReference={handleDetachInput}
          onSelectAsset={setSelectedAssetId}
          onFocus={() => {
            if (blurTimerRef.current) {
              clearTimeout(blurTimerRef.current)
              blurTimerRef.current = null
            }
          }}
          onBlur={() => {
            if (blurTimerRef.current) clearTimeout(blurTimerRef.current)
            blurTimerRef.current = setTimeout(() => {
              setMentionState(null)
              blurTimerRef.current = null
            }, 120)
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            activeProject
              ? isVideoExtendMode
                ? 'Describe ONLY what happens next after the final frame to extend this video... (Ctrl+Enter)'
                : PLACEHOLDER_BY_STUDIO[activeStudio]
              : 'Open a project folder first to run Muse models...'
          }
          disabled={!activeProject}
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

            {/* Automatic Output Subfolder Indicator (with optional override) */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <Folder className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-sky)' }} />
              {!editingFolder ? (
                <button
                  type="button"
                  disabled={!activeProject}
                  onClick={() => setEditingFolder(true)}
                  className="flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-md border cursor-pointer transition-colors disabled:opacity-40"
                  style={{
                    backgroundColor: 'var(--bg-elevated)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)'
                  }}
                  title="Automatically chosen from the selected model. Click to override."
                >
                  <span>{isCustomFolder ? 'Saving to' : 'Auto-saves to'}</span>
                  <span className="font-mono font-medium" style={{ color: 'var(--text-primary)' }}>
                    outputs/{displayedFolder}
                  </span>
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <select
                    value={displayedFolder}
                    onChange={(e) => {
                      setActiveSubfolder(e.target.value)
                      setEditingFolder(false)
                    }}
                    disabled={!activeProject}
                    className="text-xs font-mono px-2 py-0.5 rounded border outline-none cursor-pointer"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)'
                    }}
                  >
                    {folderOptions.map((folder) => (
                      <option key={folder} value={folder}>
                        outputs/{folder}
                        {folder === defaultModelFolder ? ' (auto)' : ''}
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
                  {isCustomFolder && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveSubfolder(defaultModelFolder, false)
                        setEditingFolder(false)
                      }}
                      className="text-xs px-1.5 py-0.5 rounded cursor-pointer hover:underline"
                      style={{ color: 'var(--accent-sky)' }}
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingFolder(false)
                      setCreatingFolder(false)
                    }}
                    className="p-0.5 rounded cursor-pointer"
                    style={{ color: 'var(--text-muted)' }}
                    title="Close folder override"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              <InfoTooltip
                label="Output folder"
                text="Outputs automatically save to the folder matching your selected model (e.g. outputs/video for Muse Video). Click the badge if you want to override it."
              />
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
                    className="w-24 text-xs px-1.5 py-0.5 rounded border outline-none"
                    style={{
                      backgroundColor: 'var(--bg-elevated)',
                      borderColor: 'var(--border-strong)',
                      color: 'var(--text-primary)'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => void handleAddSubfolder()}
                    className="text-xs px-1.5 py-0.5 rounded text-white font-medium cursor-pointer"
                    style={{ backgroundColor: 'var(--accent-primary)' }}
                  >
                    Create
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Cost Estimate Badge */}
            {costEstimate && (
              <span
                className="text-sm font-mono font-semibold tabular-nums px-3 py-1 rounded-full border"
                style={{
                  backgroundColor: costEstimate.hasUnknownInputDuration
                    ? 'var(--status-warning-soft, var(--accent-soft))'
                    : 'var(--accent-soft)',
                  borderColor: costEstimate.hasUnknownInputDuration
                    ? 'var(--status-warning)'
                    : 'var(--accent-border)',
                  color: costEstimate.hasUnknownInputDuration
                    ? 'var(--status-warning)'
                    : 'var(--text-primary)'
                }}
                title={costEstimate.tooltip}
              >
                Est. {costEstimate.label}
              </span>
            )}

            {/* Run / Cancel Button */}
            {isRunning ? (
              <button
                type="button"
                onClick={() => void cancelActiveRun()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer transition-opacity hover:opacity-90"
                style={{ backgroundColor: 'var(--status-error)' }}
              >
                <Loader2 className="w-4 h-4 animate-spin" />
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
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold text-white cursor-pointer transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                {isVideoExtendMode ? 'Extend' : 'Run'}
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
      </div>
    </div>
  )
}
