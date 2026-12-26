import {
  AudioLines,
  Brain,
  Clapperboard,
  FileCode2,
  Image as ImageIcon,
  KeyRound,
  Moon,
  PanelLeft,
  PanelRight,
  Scan,
  Sparkles,
  Sun
} from 'lucide-react'
import type { StudioMode } from '@shared/types'
import { useAppStore } from '../../store/useAppStore'
import { ProjectSwitcher } from '../projects/ProjectSwitcher'
import { UpdateButton } from '../updates/UpdateButton'
import { UsagePill } from '../usage/UsagePill'

interface StudioTab {
  id: StudioMode
  label: string
  icon: React.ComponentType<{ className?: string }>
}

const STUDIO_TABS: StudioTab[] = [
  { id: 'mixed', label: 'Mixed', icon: Sparkles },
  { id: 'reasoning', label: 'Reasoning', icon: Brain },
  { id: 'image', label: 'Image', icon: ImageIcon },
  { id: 'video', label: 'Video', icon: Clapperboard },
  { id: 'voice', label: 'Voice', icon: AudioLines },
  { id: 'segment', label: 'Segment', icon: Scan }
]

export function TopBar() {
  const activeStudio = useAppStore((s) => s.activeStudio)
  const setActiveStudio = useAppStore((s) => s.setActiveStudio)
  const keyStatus = useAppStore((s) => s.keyStatus)
  const setApiKeyModalOpen = useAppStore((s) => s.setApiKeyModalOpen)
  const setInternalPromptsModalOpen = useAppStore((s) => s.setInternalPromptsModalOpen)
  const internalPrompts = useAppStore((s) => s.internalPrompts)
  const hasCustomizedPrompt = internalPrompts.some((p) => p.isCustomized)
  const hasNewerPromptDefault = internalPrompts.some((p) => p.hasNewerDefault)
  const theme = useAppStore((s) => s.theme)
  const toggleTheme = useAppStore((s) => s.toggleTheme)
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed)
  const setSidebarCollapsed = useAppStore((s) => s.setSidebarCollapsed)
  const inspectorCollapsed = useAppStore((s) => s.inspectorCollapsed)
  const setInspectorCollapsed = useAppStore((s) => s.setInspectorCollapsed)

  return (
    <header
      className="h-12 shrink-0 border-b px-3 flex items-center justify-between gap-2 select-none transition-colors overflow-x-auto"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--accent-border)'
      }}
    >
      {/* Left: Sidebar Toggle + Brand + Project Switcher */}
      <div className="flex items-center gap-2 min-w-0 shrink">
        <button
          type="button"
          onClick={() => void setSidebarCollapsed(!sidebarCollapsed)}
          title={sidebarCollapsed ? 'Show sidebar (Ctrl+B)' : 'Hide sidebar (Ctrl+B)'}
          aria-label={sidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
          aria-pressed={!sidebarCollapsed}
          className="h-8 w-8 flex items-center justify-center rounded-lg transition-colors cursor-pointer shrink-0"
          style={{
            color: sidebarCollapsed ? 'var(--text-muted)' : 'var(--text-secondary)',
            backgroundColor: sidebarCollapsed ? 'transparent' : 'var(--bg-elevated)'
          }}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 shrink-0 pr-1">
          <div
            className="w-7 h-7 rounded-lg flex items-center justify-center transition-colors"
            style={{
              background:
                'linear-gradient(135deg, var(--accent-primary) 0%, var(--accent-sky) 100%)',
              boxShadow: '0 2px 10px var(--accent-soft)'
            }}
          >
            <Sparkles className="w-3.5 h-3.5 text-white" />
          </div>
          <span
            className="hidden sm:inline text-sm font-semibold tracking-tight"
            style={{ color: 'var(--text-primary)' }}
          >
            Muse Studio
          </span>
        </div>

        <ProjectSwitcher />
      </div>

      {/* Center: 5 Studio Tabs */}
      <nav
        className="flex items-center gap-0.5 p-0.5 rounded-xl border shrink-0"
        style={{
          backgroundColor: 'var(--bg-canvas)',
          borderColor: 'var(--border-subtle)'
        }}
        aria-label="Studio modes"
      >
        {STUDIO_TABS.map((tab) => {
          const Icon = tab.icon
          const active = activeStudio === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveStudio(tab.id)}
              aria-current={active ? 'page' : undefined}
              aria-label={tab.label}
              className="flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-xs font-medium transition-all cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: active ? 'var(--accent-primary)' : 'transparent',
                color: active ? '#FFFFFF' : 'var(--text-secondary)'
              }}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">{tab.label}</span>
            </button>
          )
        })}
      </nav>

      {/* Right: Usage Pill + Update Button + Prompts + API Key Status + Theme Toggle + Inspector Toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <UsagePill />
        <UpdateButton />

        <button
          type="button"
          onClick={() => setInternalPromptsModalOpen(true)}
          className="relative flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: hasNewerPromptDefault
              ? 'rgba(245, 158, 11, 0.45)'
              : hasCustomizedPrompt
                ? 'var(--accent-border)'
                : 'var(--border-subtle)',
            color: 'var(--text-primary)'
          }}
          title="View or customize internal prompts for reasoning models"
          aria-label="Internal Prompts"
        >
          <FileCode2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--accent-sky)' }} />
          <span className="hidden lg:inline">Prompts</span>
          {(hasCustomizedPrompt || hasNewerPromptDefault) && (
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: hasNewerPromptDefault
                  ? 'var(--status-warning)'
                  : 'var(--accent-sky)'
              }}
            />
          )}
        </button>

        <button
          type="button"
          onClick={() => setApiKeyModalOpen(true)}
          className="flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: keyStatus.configured
              ? 'rgba(16, 185, 129, 0.35)'
              : 'rgba(245, 158, 11, 0.4)',
            color: 'var(--text-primary)'
          }}
          title="Configure hidden write-only Meta Model API key"
        >
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{
              backgroundColor: keyStatus.configured
                ? 'var(--status-success)'
                : keyStatus.state === 'corrupted'
                  ? 'var(--status-error)'
                  : 'var(--status-warning)'
            }}
          />
          <KeyRound className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--text-secondary)' }} />
          <span className="hidden lg:inline">
            {keyStatus.configured ? 'Key Configured' : 'Set API Key'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => void toggleTheme()}
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="h-8 w-8 flex items-center justify-center rounded-lg border transition-colors cursor-pointer shrink-0"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
            color: 'var(--text-secondary)'
          }}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => void setInspectorCollapsed(!inspectorCollapsed)}
          title={inspectorCollapsed ? 'Show inspector (Ctrl+I)' : 'Hide inspector (Ctrl+I)'}
          aria-label={inspectorCollapsed ? 'Show inspector' : 'Hide inspector'}
          aria-pressed={!inspectorCollapsed}
          className="h-8 w-8 flex items-center justify-center rounded-lg transition-colors cursor-pointer shrink-0"
          style={{
            color: inspectorCollapsed ? 'var(--text-muted)' : 'var(--text-secondary)',
            backgroundColor: inspectorCollapsed ? 'transparent' : 'var(--bg-elevated)'
          }}
        >
          <PanelRight className="w-4 h-4" />
        </button>
      </div>
    </header>
  )
}
