import { AlertTriangle, Folder, FolderOpen } from 'lucide-react'
import { useAppStore } from '../../store/useAppStore'

function folderBasename(filePath: string | null): string {
  if (!filePath) return ''
  const trimmed = filePath.replace(/[\\/]+$/, '')
  const parts = trimmed.split(/[\\/]/)
  return parts[parts.length - 1] || trimmed
}

export function ProjectSwitcher() {
  const workspaceRootPath = useAppStore((s) => s.workspaceRootPath)
  const workspaceExists = useAppStore((s) => s.workspaceExists)
  const activeProject = useAppStore((s) => s.activeProject)
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useAppStore((s) => s.setSidebarCollapsed)

  const workspaceName = folderBasename(workspaceRootPath)
  const missingWorkspace = Boolean(workspaceRootPath && !workspaceExists)

  const handleClick = () => {
    if (sidebarCollapsed) {
      void setSidebarCollapsed(false)
    }
    window.dispatchEvent(new CustomEvent('muse:focus-projects'))
  }

  const tooltip = missingWorkspace
    ? `Workspace folder missing: ${workspaceRootPath} (click to manage in side panel)`
    : activeProject
      ? `${activeProject.rootPath} (click to switch projects in side panel)`
      : workspaceRootPath
        ? `${workspaceRootPath} (click to create or select a project in side panel)`
        : 'Click to select a projects folder in the side panel'

  return (
    <button
      type="button"
      onClick={handleClick}
      className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs transition-colors cursor-pointer max-w-[280px] min-w-0 hover:opacity-90"
      style={{
        backgroundColor: missingWorkspace ? 'var(--status-warning-soft)' : 'var(--bg-elevated)',
        borderColor: missingWorkspace
          ? 'rgba(245, 158, 11, 0.45)'
          : activeProject
            ? 'var(--border-subtle)'
            : 'var(--accent-border)',
        color: 'var(--text-primary)'
      }}
      title={tooltip}
    >
      {missingWorkspace ? (
        <AlertTriangle
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: 'var(--status-warning)' }}
        />
      ) : activeProject ? (
        <FolderOpen
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: 'var(--accent-sky)' }}
        />
      ) : (
        <Folder
          className="w-3.5 h-3.5 shrink-0"
          style={{ color: workspaceRootPath ? 'var(--accent-sky)' : 'var(--text-muted)' }}
        />
      )}

      {!workspaceRootPath ? (
        <span className="truncate font-medium" style={{ color: 'var(--accent-sky)' }}>
          Select Folder
        </span>
      ) : missingWorkspace ? (
        <span className="truncate font-medium" style={{ color: 'var(--status-warning)' }}>
          {workspaceName} (missing)
        </span>
      ) : activeProject ? (
        <span className="flex items-center gap-1 min-w-0 truncate">
          <span
            className="truncate max-w-[110px]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {workspaceName}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>/</span>
          <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
            {activeProject.name}
          </span>
        </span>
      ) : (
        <span className="flex items-center gap-1 min-w-0 truncate">
          <span
            className="truncate max-w-[120px]"
            style={{ color: 'var(--text-primary)' }}
          >
            {workspaceName}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>/</span>
          <span className="truncate" style={{ color: 'var(--text-muted)' }}>
            No project
          </span>
        </span>
      )}
    </button>
  )
}
