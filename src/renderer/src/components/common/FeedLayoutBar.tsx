import { Columns3, LayoutGrid, List } from 'lucide-react'
import { useAppStore, type FeedLayout } from '../../store/useAppStore'

const LAYOUT_OPTIONS: Array<{
  id: FeedLayout
  label: string
  title: string
  icon: React.ComponentType<{ className?: string }>
}> = [
  { id: 'list', label: 'List', title: 'Single-column vertical feed', icon: List },
  { id: 'gallery', label: 'Gallery', title: 'Uniform grid layout', icon: LayoutGrid },
  {
    id: 'mosaic',
    label: 'Mosaic',
    title: 'Masonry layout stacked by natural aspect ratio',
    icon: Columns3
  }
]

export function FeedLayoutBar() {
  const feedLayout = useAppStore((s) => s.feedLayout)
  const setFeedLayout = useAppStore((s) => s.setFeedLayout)

  return (
    <div
      className="shrink-0 px-4 py-2 border-b flex items-center justify-start"
      style={{
        backgroundColor: 'var(--bg-canvas)',
        borderColor: 'var(--border-subtle)'
      }}
    >
      <div
        className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)'
        }}
        role="group"
        aria-label="Feed layout"
      >
        {LAYOUT_OPTIONS.map((opt) => {
          const Icon = opt.icon
          const active = feedLayout === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFeedLayout(opt.id)}
              title={opt.title}
              aria-pressed={active}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                color: active ? 'var(--accent-sky)' : 'var(--text-secondary)',
                boxShadow: active ? 'inset 0 0 0 1px var(--accent-border)' : 'none'
              }}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{opt.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
