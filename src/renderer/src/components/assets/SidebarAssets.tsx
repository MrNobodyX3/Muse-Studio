import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileAudio,
  FileCode,
  FileImage,
  FileJson,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Loader2,
  Pencil,
  Plus,
  PlusCircle,
  Save,
  Scan,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { resolveGenerationPrompts } from '@shared/promptRecovery'
import type { AssetRef, Modality } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'
import { PromptRecoveryBlock } from '../common/PromptRecoveryBlock'
import { VideoThumbnail } from '../common/VideoThumbnail'

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function folderBasename(filePath: string | null): string {
  if (!filePath) return ''
  const trimmed = filePath.replace(/[\\/]+$/, '')
  const parts = trimmed.split(/[\\/]/)
  return parts[parts.length - 1] || trimmed
}

function ModalityIcon({ modality, className = 'w-4 h-4' }: { modality: Modality; className?: string }) {
  switch (modality) {
    case 'image':
      return <FileImage className={className} style={{ color: 'var(--accent-sky)' }} />
    case 'video':
      return <FileVideo className={className} style={{ color: 'var(--status-streaming)' }} />
    case 'audio':
      return <FileAudio className={className} style={{ color: 'var(--status-warning)' }} />
    case 'pdf':
      return <FileText className={className} style={{ color: 'var(--status-error)' }} />
    case 'json':
      return <FileJson className={className} style={{ color: 'var(--status-success)' }} />
    case 'mask':
      return <Scan className={className} style={{ color: 'var(--status-streaming)' }} />
    default:
      return <FileCode className={className} style={{ color: 'var(--text-secondary)' }} />
  }
}

export function SidebarAssets() {
  const workspaceRootPath = useAppStore((s) => s.workspaceRootPath)
  const workspaceExists = useAppStore((s) => s.workspaceExists)
  const workspaceProjects = useAppStore((s) => s.workspaceProjects)
  const isLoadingWorkspace = useAppStore((s) => s.isLoadingWorkspace)
  const isCreatingProject = useAppStore((s) => s.isCreatingProject)
  const isLoadingProject = useAppStore((s) => s.isLoadingProject)

  const activeProject = useAppStore((s) => s.activeProject)
  const assets = useAppStore((s) => s.assets)
  const subfolders = useAppStore((s) => s.subfolders)
  const activeSubfolder = useAppStore((s) => s.activeSubfolder)
  const selectedAssetId = useAppStore((s) => s.selectedAssetId)
  const attachedInputs = useAppStore((s) => s.attachedInputs)
  const isLoadingAssets = useAppStore((s) => s.isLoadingAssets)

  const selectWorkspaceFolder = useAppStore((s) => s.selectWorkspaceFolder)
  const createProjectInWorkspace = useAppStore((s) => s.createProjectInWorkspace)
  const revealWorkspaceFolder = useAppStore((s) => s.revealWorkspaceFolder)
  const openProject = useAppStore((s) => s.openProject)
  const revealProjectFolder = useAppStore((s) => s.revealProjectFolder)

  const importFilesDialog = useAppStore((s) => s.importFilesDialog)
  const importFilePaths = useAppStore((s) => s.importFilePaths)
  const addTextReference = useAppStore((s) => s.addTextReference)
  const promoteOutputToReference = useAppStore((s) => s.promoteOutputToReference)
  const createSubfolder = useAppStore((s) => s.createSubfolder)
  const revealAsset = useAppStore((s) => s.revealAsset)
  const renameAsset = useAppStore((s) => s.renameAsset)
  const deleteAsset = useAppStore((s) => s.deleteAsset)
  const readAssetText = useAppStore((s) => s.readAssetText)
  const setSelectedAssetId = useAppStore((s) => s.setSelectedAssetId)
  const setActiveSubfolder = useAppStore((s) => s.setActiveSubfolder)
  const attachInput = useAppStore((s) => s.attachInput)
  const reusePrompt = useAppStore((s) => s.reusePrompt)

  const [projectsExpanded, setProjectsExpanded] = useState(true)
  const [showNewProject, setShowNewProject] = useState(false)
  const [newProjectName, setNewProjectName] = useState('')
  const [projectsHighlight, setProjectsHighlight] = useState(false)

  const [refsExpanded, setRefsExpanded] = useState(true)
  const [outputsExpanded, setOutputsExpanded] = useState(true)
  const [collapsedOutputFolders, setCollapsedOutputFolders] = useState<Record<string, boolean>>({})
  const [dragActive, setDragActive] = useState(false)
  const [modalityFilter, setModalityFilter] = useState<'all' | Modality>('all')

  // Text note modal state
  const [noteModalOpen, setNoteModalOpen] = useState(false)
  const [noteTitle, setNoteTitle] = useState('')
  const [noteContent, setNoteContent] = useState('')
  const [isSavingNote, setIsSavingNote] = useState(false)

  // New subfolder inline input state
  const [showNewFolder, setShowNewFolder] = useState(false)
  const [newFolderName, setNewFolderName] = useState('')

  // Inline rename state
  const [renamingAssetId, setRenamingAssetId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')

  // In-app delete confirmation modal state (avoids native window.confirm focus bug on Electron)
  const [pendingDeleteAsset, setPendingDeleteAsset] = useState<AssetRef | null>(null)
  const [isDeletingAsset, setIsDeletingAsset] = useState(false)

  // Preview modal state
  const [previewAsset, setPreviewAsset] = useState<AssetRef | null>(null)
  const [previewText, setPreviewText] = useState<string | null>(null)
  const [isLoadingPreview, setIsLoadingPreview] = useState(false)

  const projectsSectionRef = useRef<HTMLElement>(null)
  const newProjectInputRef = useRef<HTMLInputElement>(null)

  const workspaceFolderName = folderBasename(workspaceRootPath)
  const showInlineNewProject =
    Boolean(workspaceRootPath && workspaceExists) &&
    (showNewProject || workspaceProjects.length === 0)

  // Listen for TopBar breadcrumb click or executeRun hint
  useEffect(() => {
    const handleFocusProjects = () => {
      setProjectsExpanded(true)
      setProjectsHighlight(true)
      projectsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      window.setTimeout(() => {
        setProjectsHighlight(false)
      }, 1100)
      if (workspaceRootPath && workspaceExists && (!activeProject || showInlineNewProject)) {
        window.setTimeout(() => {
          newProjectInputRef.current?.focus()
        }, 60)
      }
    }
    window.addEventListener('muse:focus-projects', handleFocusProjects)
    return () => window.removeEventListener('muse:focus-projects', handleFocusProjects)
  }, [workspaceRootPath, workspaceExists, activeProject, showInlineNewProject])

  useEffect(() => {
    if (showNewProject) {
      window.setTimeout(() => newProjectInputRef.current?.focus(), 0)
    }
  }, [showNewProject])

  useEffect(() => {
    if (!pendingDeleteAsset) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeletingAsset) {
        e.preventDefault()
        setPendingDeleteAsset(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pendingDeleteAsset, isDeletingAsset])

  useEffect(() => {
    if (!noteModalOpen && !previewAsset) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (previewAsset) setPreviewAsset(null)
        else if (noteModalOpen) setNoteModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [noteModalOpen, previewAsset])

  const attachedIds = useMemo(
    () => new Set(attachedInputs.map((a) => a.id)),
    [attachedInputs]
  )

  const references = useMemo(
    () =>
      assets.filter(
        (a) =>
          a.kind === 'reference' &&
          (modalityFilter === 'all' || a.modality === modalityFilter)
      ),
    [assets, modalityFilter]
  )

  const outputs = useMemo(
    () =>
      assets.filter(
        (a) =>
          a.kind === 'output' &&
          (modalityFilter === 'all' || a.modality === modalityFilter)
      ),
    [assets, modalityFilter]
  )

  const allSubfolders = useMemo(() => {
    const set = new Set<string>(subfolders)
    for (const out of outputs) {
      if (out.subfolder) set.add(out.subfolder)
    }
    return Array.from(set).sort()
  }, [subfolders, outputs])

  const outputsBySubfolder = useMemo(() => {
    const map = new Map<string, AssetRef[]>()
    for (const folder of allSubfolders) {
      map.set(folder, [])
    }
    for (const out of outputs) {
      const key = out.subfolder || 'other'
      const list = map.get(key) ?? []
      list.push(out)
      map.set(key, list)
    }
    return map
  }, [allSubfolders, outputs])

  useEffect(() => {
    setCollapsedOutputFolders({})
  }, [activeProject?.id])

  const toggleOutputFolder = (folder: string) => {
    setCollapsedOutputFolders((prev) => ({ ...prev, [folder]: !prev[folder] }))
  }

  const handleCreateProject = async () => {
    const trimmed = newProjectName.trim()
    if (!trimmed || isCreatingProject) return
    const ok = await createProjectInWorkspace(trimmed)
    if (ok) {
      setNewProjectName('')
      setShowNewProject(false)
    }
  }

  const handleOpenPreview = async (asset: AssetRef) => {
    setSelectedAssetId(asset.id)
    setPreviewAsset(asset)
    setPreviewText(null)
    if (asset.modality === 'text' || asset.modality === 'json') {
      setIsLoadingPreview(true)
      try {
        const text = await readAssetText(asset.id)
        setPreviewText(text)
      } finally {
        setIsLoadingPreview(false)
      }
    }
  }

  const handleDragOver = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    if (!dragActive) setDragActive(true)
  }

  const handleDragLeave = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
  }

  const handleDrop = async (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    if (!activeProject) return

    const files = Array.from(e.dataTransfer.files)
    const paths = files
      .map((f) => {
        try {
          if (typeof window !== 'undefined' && window.muse?.assets?.getPathForFile) {
            return window.muse.assets.getPathForFile(f)
          }
        } catch {
          // Fallback for non-Electron environments
        }
        return (f as File & { path?: string }).path
      })
      .filter((p): p is string => Boolean(p && p.length > 0))
    if (paths.length > 0) {
      await importFilePaths(paths)
    }
  }

  const handleSaveNote = async () => {
    if (!noteTitle.trim() || !noteContent.trim()) return
    setIsSavingNote(true)
    try {
      const created = await addTextReference(noteTitle.trim(), noteContent)
      if (created) {
        setNoteModalOpen(false)
        setNoteTitle('')
        setNoteContent('')
      }
    } finally {
      setIsSavingNote(false)
    }
  }

  const handleCreateSubfolder = async () => {
    const trimmed = newFolderName.trim()
    if (!trimmed) return
    await createSubfolder(trimmed)
    setActiveSubfolder(trimmed)
    setNewFolderName('')
    setShowNewFolder(false)
  }

  const renderAssetCard = (asset: AssetRef, isOutput: boolean) => {
    const isSelected = selectedAssetId === asset.id
    const isAttached = attachedIds.has(asset.id)

    return (
      <div
        key={asset.id}
        role="button"
        tabIndex={0}
        onClick={() => setSelectedAssetId(asset.id)}
        onDoubleClick={() => void handleOpenPreview(asset)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setSelectedAssetId(asset.id)
          }
        }}
        className="group relative flex items-center gap-2 rounded-md px-2 py-1.5 cursor-pointer transition-colors border"
        style={{
          backgroundColor: isSelected ? 'var(--bg-hover)' : 'transparent',
          borderColor: isAttached ? 'var(--accent-border)' : 'transparent'
        }}
      >
        {/* Thumbnail / icon */}
        <div
          className="w-8 h-8 rounded overflow-hidden shrink-0 flex items-center justify-center border"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)'
          }}
        >
          {asset.modality === 'image' ? (
            <img
              src={asset.url}
              alt={asset.filename}
              className="w-full h-full object-cover"
              loading="lazy"
            />
          ) : asset.modality === 'video' ? (
            <VideoThumbnail
              src={asset.url}
              cacheKey={asset.sha256 || asset.url}
              alt={asset.filename}
              className="w-full h-full object-cover"
              iconClassName="w-4 h-4"
              showBadge
            />
          ) : (
            <ModalityIcon modality={asset.modality} className="w-4 h-4" />
          )}
        </div>

        {/* Metadata */}
        <div className="min-w-0 flex-1">
          {renamingAssetId === asset.id ? (
            <input
              type="text"
              autoFocus
              value={renameDraft}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setRenameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  const next = renameDraft.trim()
                  setRenamingAssetId(null)
                  if (next && next !== asset.filename) {
                    void renameAsset(asset.id, next)
                  }
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  setRenamingAssetId(null)
                }
              }}
              onBlur={() => {
                const next = renameDraft.trim()
                setRenamingAssetId(null)
                if (next && next !== asset.filename) {
                  void renameAsset(asset.id, next)
                }
              }}
              className="w-full text-xs font-mono px-1.5 py-0.5 rounded border outline-none"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--accent-border)',
                color: 'var(--text-primary)'
              }}
            />
          ) : (
            <div className="flex items-center gap-1">
              <span
                className="text-xs font-medium truncate"
                style={{ color: 'var(--text-primary)' }}
                title={asset.filename}
              >
                {asset.filename}
              </span>
              {isAttached && (
                <span
                  className="text-[9px] px-1 py-0.5 rounded font-semibold uppercase tracking-wide shrink-0"
                  style={{
                    backgroundColor: 'var(--accent-soft)',
                    color: 'var(--accent-sky)'
                  }}
                >
                  In
                </span>
              )}
            </div>
          )}
          <div
            className="text-[10px] tabular-nums flex items-center gap-1.5 truncate"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>{asset.modality}</span>
            <span>·</span>
            <span>{formatBytes(asset.sizeBytes)}</span>
          </div>
        </div>

        {/* Hover Actions */}
        <div
          className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0 rounded px-0.5 py-0.5"
          style={{ backgroundColor: 'var(--bg-elevated)' }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            title="Use as Input"
            aria-label="Use as input"
            onClick={() => attachInput(asset)}
            className="p-1 rounded hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--accent-sky)' }}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          {isOutput && (
            <button
              type="button"
              title="Save to References"
              aria-label="Save to references"
              onClick={() => void promoteOutputToReference(asset.id)}
              className="p-1 rounded hover:opacity-80 cursor-pointer"
              style={{ color: 'var(--status-success)' }}
            >
              <Save className="w-3 h-3" />
            </button>
          )}
          <button
            type="button"
            title="Rename"
            aria-label="Rename asset"
            onClick={() => {
              setRenamingAssetId(asset.id)
              setRenameDraft(asset.filename)
            }}
            className="p-1 rounded hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Reveal in Folder"
            aria-label="Reveal in folder"
            onClick={() => void revealAsset(asset.id)}
            className="p-1 rounded hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ExternalLink className="w-3 h-3" />
          </button>
          <button
            type="button"
            title="Delete"
            aria-label="Delete asset"
            onClick={() => setPendingDeleteAsset(asset)}
            className="p-1 rounded hover:opacity-80 cursor-pointer"
            style={{ color: 'var(--status-error)' }}
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    )
  }

  return (
    <aside
      className="h-full flex flex-col select-none overflow-hidden"
      style={{
        backgroundColor: 'var(--bg-surface)'
      }}
    >
      {/* PROJECTS SECTION — All Folder Selection & Multi-Project Creation Right Here */}
      <section
        ref={projectsSectionRef}
        className="shrink-0 border-b transition-colors"
        style={{
          borderColor: 'var(--border-subtle)',
          backgroundColor: projectsHighlight ? 'var(--accent-soft)' : 'transparent'
        }}
      >
        {/* State A: No folder selected yet */}
        {!workspaceRootPath ? (
          <div className="p-3">
            <div
              className="rounded-xl border p-3.5 flex flex-col items-center text-center gap-2.5"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-subtle)'
              }}
            >
              <div
                className="w-9 h-9 rounded-lg flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent-sky)'
                }}
              >
                <FolderPlus className="w-4.5 h-4.5" />
              </div>
              <div className="space-y-1">
                <h2
                  className="text-xs font-semibold"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Choose a projects folder
                </h2>
                <p
                  className="text-[11px] leading-snug"
                  style={{ color: 'var(--text-muted)' }}
                >
                  All your projects will live as subfolders inside it.
                </p>
              </div>
              <button
                type="button"
                disabled={isLoadingWorkspace}
                onClick={() => void selectWorkspaceFolder()}
                className="w-full h-8 px-3 rounded-lg text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer transition-opacity hover:opacity-95 disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                {isLoadingWorkspace ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderOpen className="w-3.5 h-3.5" />
                )}
                Select Folder
              </button>
            </div>
          </div>
        ) : !workspaceExists ? (
          /* State B: Workspace folder missing */
          <div className="p-3">
            <div
              className="rounded-xl border p-3 space-y-2.5"
              style={{
                backgroundColor: 'var(--status-warning-soft)',
                borderColor: 'rgba(245, 158, 11, 0.38)'
              }}
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="w-4 h-4 shrink-0 mt-0.5"
                  style={{ color: 'var(--status-warning)' }}
                />
                <div className="min-w-0 space-y-0.5">
                  <div
                    className="text-xs font-semibold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Projects folder not found
                  </div>
                  <div
                    className="text-[11px] font-mono truncate"
                    style={{ color: 'var(--text-secondary)' }}
                    title={workspaceRootPath}
                  >
                    {workspaceFolderName}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={isLoadingWorkspace}
                onClick={() => void selectWorkspaceFolder()}
                className="w-full h-7 px-2.5 rounded-lg text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer hover:opacity-95 disabled:opacity-60"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                {isLoadingWorkspace ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FolderSearch className="w-3.5 h-3.5" />
                )}
                Select Another Folder
              </button>
            </div>
          </div>
        ) : (
          /* State C: Workspace folder selected */
          <div className="px-2.5 pt-2.5 pb-2 space-y-2">
            {/* Compact Workspace Header Bar */}
            <div className="flex items-center justify-between gap-1.5 px-0.5">
              <button
                type="button"
                onClick={() => setProjectsExpanded((v) => !v)}
                className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer"
                title={workspaceRootPath}
              >
                {projectsExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-muted)' }} />
                )}
                <Folder
                  className="w-3.5 h-3.5 shrink-0"
                  style={{ color: 'var(--accent-sky)' }}
                />
                <span
                  className="text-xs font-semibold truncate"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {workspaceFolderName}
                </span>
                <span
                  className="text-[10px] tabular-nums shrink-0"
                  style={{ color: 'var(--text-muted)' }}
                >
                  ({workspaceProjects.length})
                </span>
              </button>

              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  title="Change projects folder"
                  onClick={() => void selectWorkspaceFolder()}
                  disabled={isLoadingWorkspace}
                  className="p-1 rounded-md cursor-pointer transition-colors hover:opacity-85 disabled:opacity-50"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <FolderSearch className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Reveal projects folder in Explorer"
                  onClick={() => void revealWorkspaceFolder()}
                  className="p-1 rounded-md cursor-pointer transition-colors hover:opacity-85"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="New project inside this folder"
                  onClick={() => {
                    setProjectsExpanded(true)
                    setShowNewProject((v) => !v)
                  }}
                  className="ml-0.5 h-6 px-2 rounded-md text-[11px] font-medium text-white flex items-center gap-1 cursor-pointer transition-opacity hover:opacity-95"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <Plus className="w-3 h-3" />
                  New
                </button>
              </div>
            </div>

            {projectsExpanded && (
              <div className="space-y-1.5">
                {/* Inline New Project Input */}
                {showInlineNewProject && (
                  <div className="flex items-center gap-1 px-0.5">
                    <input
                      ref={newProjectInputRef}
                      type="text"
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleCreateProject()
                        } else if (e.key === 'Escape') {
                          setNewProjectName('')
                          if (workspaceProjects.length > 0) setShowNewProject(false)
                        }
                      }}
                      placeholder="Project name..."
                      disabled={isCreatingProject}
                      autoFocus={showNewProject || workspaceProjects.length === 0}
                      className="flex-1 min-w-0 h-7 text-xs px-2 rounded-md border outline-none transition-colors"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--accent-border)',
                        color: 'var(--text-primary)'
                      }}
                    />
                    <button
                      type="button"
                      disabled={isCreatingProject || !newProjectName.trim()}
                      onClick={() => void handleCreateProject()}
                      title="Create project"
                      className="h-7 w-7 rounded-md flex items-center justify-center text-white cursor-pointer shrink-0 disabled:opacity-50"
                      style={{ backgroundColor: 'var(--accent-primary)' }}
                    >
                      {isCreatingProject ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Check className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {workspaceProjects.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewProjectName('')
                          setShowNewProject(false)
                        }}
                        title="Cancel"
                        className="h-7 w-6 rounded-md flex items-center justify-center cursor-pointer shrink-0 hover:opacity-80"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Project List */}
                {workspaceProjects.length === 0 ? (
                  <p
                    className="px-1 pb-0.5 text-[11px] leading-snug"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    No projects yet — type a name above and press Enter to create your first project.
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto space-y-0.5 pr-0.5">
                    {workspaceProjects.map((project) => {
                      const isActive = activeProject?.id === project.id || activeProject?.rootPath === project.rootPath
                      return (
                        <div
                          key={project.rootPath}
                          className="group relative flex items-center gap-2 rounded-md pl-2 pr-1 py-1.5 cursor-pointer transition-colors"
                          style={{
                            backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
                            borderLeft: isActive
                              ? '2px solid var(--accent-sky)'
                              : '2px solid transparent'
                          }}
                          onClick={() => {
                            if (!isLoadingProject && !isActive) {
                              void openProject(project.rootPath)
                            }
                          }}
                          title={
                            project.initialized
                              ? project.rootPath
                              : `${project.rootPath} (click to open & initialize)`
                          }
                        >
                          {isActive ? (
                            <FolderOpen
                              className="w-3.5 h-3.5 shrink-0"
                              style={{ color: 'var(--accent-sky)' }}
                            />
                          ) : (
                            <Folder
                              className="w-3.5 h-3.5 shrink-0"
                              style={{
                                color: project.initialized
                                  ? 'var(--text-secondary)'
                                  : 'var(--text-muted)'
                              }}
                            />
                          )}
                          <span
                            className="flex-1 min-w-0 text-xs truncate"
                            style={{
                              color: isActive
                                ? 'var(--text-primary)'
                                : project.initialized
                                  ? 'var(--text-primary)'
                                  : 'var(--text-secondary)',
                              fontWeight: isActive ? 600 : 400
                            }}
                          >
                            {project.name}
                          </span>
                          <button
                            type="button"
                            title="Reveal project folder in Explorer"
                            onClick={(e) => {
                              e.stopPropagation()
                              void revealProjectFolder(project.id)
                            }}
                            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded hover:opacity-80 cursor-pointer shrink-0 transition-opacity"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ACTIVE PROJECT ASSETS (References & Outputs) */}
      {!activeProject ? (
        <div className="flex-1 flex flex-col items-center justify-center p-5 text-center gap-2 min-h-0">
          {workspaceRootPath && workspaceExists ? (
            <>
              <FolderOpen className="w-7 h-7" style={{ color: 'var(--text-muted)' }} />
              <p className="text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
                {workspaceProjects.length > 0 ? 'Select a project above' : 'Create your first project'}
              </p>
              <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
                {workspaceProjects.length > 0
                  ? 'Click any project above or hit + New to start organizing references and outputs.'
                  : 'Enter a project name above to create a subfolder for references and outputs.'}
              </p>
            </>
          ) : (
            <p className="text-[11px] leading-snug" style={{ color: 'var(--text-muted)' }}>
              References and generated outputs for your active project will appear here.
            </p>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
          {/* Assets Header + Modality Filter */}
          <div
            className="shrink-0 px-3 py-2 border-b flex flex-col gap-1.5"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-center justify-between">
              <span
                className="text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--text-secondary)' }}
              >
                Assets
              </span>
              <span
                className="text-[10px] tabular-nums px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  color: 'var(--text-muted)'
                }}
              >
                {assets.length}
              </span>
            </div>

            {/* Modality Filter Pills */}
            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {(['all', 'image', 'video', 'audio', 'text', 'pdf'] as const).map((mod) => {
                const active = modalityFilter === mod
                return (
                  <button
                    key={mod}
                    type="button"
                    onClick={() => setModalityFilter(mod)}
                    className="text-[10px] px-1.5 py-0.5 rounded capitalize cursor-pointer transition-colors shrink-0 border"
                    style={{
                      backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                      borderColor: active ? 'var(--accent-border)' : 'var(--border-subtle)',
                      color: active ? 'var(--accent-sky)' : 'var(--text-muted)'
                    }}
                  >
                    {mod}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Scrollable References + Outputs */}
          <div className="flex-1 min-h-0 overflow-y-auto px-2 py-2 space-y-4">
            {/* REFERENCES SECTION */}
            <section
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={(e) => void handleDrop(e)}
              className="rounded-lg transition-colors"
              style={{
                backgroundColor: dragActive ? 'var(--accent-soft)' : 'transparent',
                outline: dragActive ? '1px dashed var(--accent-sky)' : 'none'
              }}
            >
              <div className="flex items-center justify-between px-1 mb-1.5">
                <button
                  type="button"
                  onClick={() => setRefsExpanded((v) => !v)}
                  className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {refsExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  <span>References</span>
                  <span className="tabular-nums font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({references.length})
                  </span>
                </button>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="Import Files"
                    onClick={() => void importFilesDialog()}
                    className="p-1 rounded hover:opacity-80 cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title="Add Text Note"
                    onClick={() => setNoteModalOpen(true)}
                    className="p-1 rounded hover:opacity-80 cursor-pointer"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    <PlusCircle className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {refsExpanded && (
                <div className="space-y-1">
                  <div className="flex gap-1.5 px-1 pb-1">
                    <button
                      type="button"
                      onClick={() => void importFilesDialog()}
                      className="flex-1 flex items-center justify-center gap-1 text-[11px] font-medium py-1.5 rounded-md border cursor-pointer transition-colors"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)'
                      }}
                    >
                      <Upload className="w-3 h-3" />
                      Import
                    </button>
                    <button
                      type="button"
                      onClick={() => setNoteModalOpen(true)}
                      className="flex-1 flex items-center justify-center gap-1 text-[11px] font-medium py-1.5 rounded-md border cursor-pointer transition-colors"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-primary)'
                      }}
                    >
                      <FileText className="w-3 h-3" />
                      + Note
                    </button>
                  </div>

                  {references.length === 0 ? (
                    <div
                      className="mx-1 py-4 px-2 rounded-md border border-dashed text-center text-[11px]"
                      style={{
                        borderColor: 'var(--border-subtle)',
                        color: 'var(--text-muted)'
                      }}
                    >
                      {isLoadingAssets
                        ? 'Loading references...'
                        : 'Drop files here or click Import / + Note'}
                    </div>
                  ) : (
                    references.map((asset) => renderAssetCard(asset, false))
                  )}
                </div>
              )}
            </section>

            {/* OUTPUTS SECTION */}
            <section>
              <div className="flex items-center justify-between px-1 mb-1.5">
                <button
                  type="button"
                  onClick={() => setOutputsExpanded((v) => !v)}
                  className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {outputsExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                  <span>Outputs</span>
                  <span className="tabular-nums font-normal" style={{ color: 'var(--text-muted)' }}>
                    ({outputs.length})
                  </span>
                </button>
                <button
                  type="button"
                  title="New Output Subfolder"
                  onClick={() => setShowNewFolder((v) => !v)}
                  className="p-1 rounded hover:opacity-80 cursor-pointer"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              </div>

              {outputsExpanded && (
                <div className="space-y-1.5">
                  {showNewFolder && (
                    <div className="flex items-center gap-1 px-1 pb-1">
                      <input
                        type="text"
                        value={newFolderName}
                        onChange={(e) => setNewFolderName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleCreateSubfolder()
                          if (e.key === 'Escape') setShowNewFolder(false)
                        }}
                        placeholder="subfolder-name"
                        autoFocus
                        className="flex-1 text-xs px-2 py-1 rounded border outline-none"
                        style={{
                          backgroundColor: 'var(--bg-input)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--text-primary)'
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => void handleCreateSubfolder()}
                        className="text-xs px-2 py-1 rounded font-medium text-white cursor-pointer"
                        style={{ backgroundColor: 'var(--accent-primary)' }}
                      >
                        Add
                      </button>
                    </div>
                  )}

                  {allSubfolders.map((folder) => {
                    const items = outputsBySubfolder.get(folder) ?? []
                    const isActive = activeSubfolder === folder
                    const isCollapsed = Boolean(collapsedOutputFolders[folder])
                    const isExpanded = !isCollapsed
                    return (
                      <div key={folder} className="space-y-0.5">
                        <div
                          className="w-full flex items-center justify-between px-1.5 py-1 rounded-md text-xs transition-colors"
                          style={{
                            backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
                            color: isActive ? 'var(--accent-sky)' : 'var(--text-secondary)'
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => toggleOutputFolder(folder)}
                            aria-label={isExpanded ? `Collapse ${folder}` : `Expand ${folder}`}
                            aria-expanded={isExpanded}
                            title={isExpanded ? `Collapse ${folder}` : `Expand ${folder}`}
                            className="p-0.5 rounded hover:opacity-80 cursor-pointer shrink-0"
                            style={{ color: isActive ? 'var(--accent-sky)' : 'var(--text-muted)' }}
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isActive) {
                                toggleOutputFolder(folder)
                              } else {
                                setActiveSubfolder(folder)
                                if (isCollapsed) {
                                  setCollapsedOutputFolders((prev) => ({ ...prev, [folder]: false }))
                                }
                              }
                            }}
                            className="flex-1 flex items-center justify-between min-w-0 pl-1 pr-0.5 text-left cursor-pointer"
                          >
                            <span className="flex items-center gap-1.5 truncate">
                              {isActive ? (
                                <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <Folder className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span className="truncate font-medium">{folder}</span>
                            </span>
                            <span
                              className="text-[10px] tabular-nums ml-2 shrink-0"
                              style={{ color: isActive ? 'var(--accent-sky)' : 'var(--text-muted)' }}
                            >
                              {items.length}
                            </span>
                          </button>
                        </div>

                        {isExpanded && items.length > 0 && (
                          <div
                            className="pl-2 ml-3 border-l space-y-0.5"
                            style={{ borderColor: 'var(--border-subtle)' }}
                          >
                            {items.map((asset) => renderAssetCard(asset, true))}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Text Note Modal */}
      {noteModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.65)' }}
          onClick={() => setNoteModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="text-note-modal-title"
        >
          <div
            className="w-full max-w-md rounded-xl border p-4 shadow-xl space-y-3"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 id="text-note-modal-title" className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                New Text Reference Note
              </h3>
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                className="p-1 rounded cursor-pointer"
                style={{ color: 'var(--text-muted)' }}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <input
                type="text"
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="Note title (e.g. Style guide)"
                className="w-full text-xs px-3 py-2 rounded-lg border outline-none"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
              />
              <textarea
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                rows={7}
                placeholder="Write markdown or plain text reference notes..."
                className="w-full text-xs px-3 py-2 rounded-lg border outline-none resize-y font-mono"
                style={{
                  backgroundColor: 'var(--bg-input)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-primary)'
                }}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNoteModalOpen(false)}
                className="px-3 py-1.5 rounded-lg text-xs border cursor-pointer"
                style={{
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)'
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSavingNote || !noteTitle.trim() || !noteContent.trim()}
                onClick={() => void handleSaveNote()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-white cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--accent-primary)' }}
              >
                {isSavingNote ? 'Saving...' : 'Save Note'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Asset Preview Modal */}
      {previewAsset && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6"
          style={{ backgroundColor: 'rgba(0,0,0,0.75)' }}
          onClick={() => setPreviewAsset(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="asset-preview-modal-title"
        >
          <div
            className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-xl border overflow-hidden shadow-2xl"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between px-4 py-3 border-b"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <div className="min-w-0">
                <h3 id="asset-preview-modal-title" className="text-sm font-semibold truncate" style={{ color: 'var(--text-primary)' }}>
                  {previewAsset.filename}
                </h3>
                <p className="text-[11px] font-mono truncate" style={{ color: 'var(--text-muted)' }}>
                  {previewAsset.relativePath} · {formatBytes(previewAsset.sizeBytes)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    attachInput(previewAsset)
                    setPreviewAsset(null)
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--accent-primary)' }}
                >
                  <Plus className="w-3.5 h-3.5" />
                  Use as Input
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewAsset(null)}
                  className="p-1 rounded cursor-pointer"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
              {previewAsset.modality === 'image' ? (
                <img
                  src={previewAsset.url}
                  alt={previewAsset.filename}
                  className="max-w-full max-h-[65vh] rounded-lg object-contain"
                />
              ) : previewAsset.modality === 'video' ? (
                <video
                  src={previewAsset.url}
                  controls
                  className="max-w-full max-h-[65vh] rounded-lg"
                />
              ) : previewAsset.modality === 'audio' ? (
                <audio src={previewAsset.url} controls className="w-full max-w-md" />
              ) : previewAsset.modality === 'text' || previewAsset.modality === 'json' ? (
                <pre
                  className="w-full max-h-[65vh] overflow-auto text-xs font-mono p-3 rounded-lg border whitespace-pre-wrap"
                  style={{
                    backgroundColor: 'var(--bg-input)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-primary)'
                  }}
                >
                  {isLoadingPreview ? 'Loading...' : (previewText ?? '(Unable to load text preview)')}
                </pre>
              ) : (
                <div className="text-center space-y-2">
                  <ModalityIcon modality={previewAsset.modality} className="w-10 h-10 mx-auto" />
                  <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                    Preview not available for {previewAsset.mimeType}
                  </p>
                  <button
                    type="button"
                    onClick={() => void revealAsset(previewAsset.id)}
                    className="text-xs underline cursor-pointer"
                    style={{ color: 'var(--accent-sky)' }}
                  >
                    Reveal in Explorer
                  </button>
                </div>
              )}
            </div>
            {(() => {
              const previewPrompts = resolveGenerationPrompts(previewAsset)
              if (!previewPrompts.hasAny) return null
              return (
                <div
                  className="px-4 py-3 border-t max-h-48 overflow-y-auto"
                  style={{
                    borderColor: 'var(--border-subtle)',
                    backgroundColor: 'var(--bg-surface)'
                  }}
                >
                  <PromptRecoveryBlock
                    {...previewPrompts}
                    compact
                    onReuse={(text, label) => {
                      reusePrompt(text, label)
                      setPreviewAsset(null)
                    }}
                  />
                </div>
              )
            })()}
          </div>
        </div>
      )}
      {/* Delete Confirmation Modal (in-app portal; avoids native confirm focus loss in Electron) */}
      {pendingDeleteAsset &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center p-4"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.58)' }}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !isDeletingAsset) {
                setPendingDeleteAsset(null)
              }
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-asset-title"
          >
            <div
              className="w-full max-w-sm rounded-2xl border p-5 space-y-4"
              style={{
                backgroundColor: 'var(--bg-elevated)',
                borderColor: 'var(--border-strong)',
                boxShadow: 'var(--shadow-lg)'
              }}
            >
              <div className="flex items-start gap-3">
                <div
                  className="p-2 rounded-lg shrink-0"
                  style={{ backgroundColor: 'var(--status-error-soft)' }}
                >
                  <Trash2 className="w-4 h-4" style={{ color: 'var(--status-error)' }} />
                </div>
                <div className="min-w-0 space-y-1">
                  <h3
                    id="delete-asset-title"
                    className="text-sm font-semibold"
                    style={{ color: 'var(--text-primary)' }}
                  >
                    Delete file?
                  </h3>
                  <p className="text-xs leading-relaxed break-all" style={{ color: 'var(--text-secondary)' }}>
                    Permanently delete <strong style={{ color: 'var(--text-primary)' }}>{pendingDeleteAsset.filename}</strong> from this project?
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isDeletingAsset}
                  onClick={() => setPendingDeleteAsset(null)}
                  className="px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    borderColor: 'var(--border-subtle)',
                    color: 'var(--text-secondary)'
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeletingAsset}
                  autoFocus
                  onClick={async () => {
                    const target = pendingDeleteAsset
                    setIsDeletingAsset(true)
                    try {
                      await deleteAsset(target.id)
                      setPendingDeleteAsset(null)
                    } finally {
                      setIsDeletingAsset(false)
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-xs font-semibold text-white cursor-pointer hover:opacity-90 disabled:opacity-50"
                  style={{ backgroundColor: 'var(--status-error)' }}
                >
                  {isDeletingAsset ? 'Deleting...' : 'Delete'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </aside>
  )
}
