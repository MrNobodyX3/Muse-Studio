import { lazy, Suspense, useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { useAppStore } from './store/useAppStore'
import { TopBar } from './components/layout/TopBar'
import { SidebarAssets } from './components/assets/SidebarAssets'
import { Composer } from './components/workspace/Composer'
import { FeedLayoutBar } from './components/common/FeedLayoutBar'
import { InspectorPanel } from './components/inspector/InspectorPanel'

const ApiKeyModal = lazy(() =>
  import('./components/auth/ApiKeyModal').then((m) => ({ default: m.ApiKeyModal }))
)
const InternalPromptsModal = lazy(() =>
  import('./components/settings/InternalPromptsModal').then((m) => ({
    default: m.InternalPromptsModal
  }))
)
const UsageDrawer = lazy(() =>
  import('./components/usage/UsageDrawer').then((m) => ({ default: m.UsageDrawer }))
)
const ReasoningStudio = lazy(() =>
  import('./components/studios/ReasoningStudio').then((m) => ({ default: m.ReasoningStudio }))
)
const ImageStudio = lazy(() =>
  import('./components/studios/ImageStudio').then((m) => ({ default: m.ImageStudio }))
)
const VideoStudio = lazy(() =>
  import('./components/studios/VideoStudio').then((m) => ({ default: m.VideoStudio }))
)
const VoiceStudio = lazy(() =>
  import('./components/studios/VoiceStudio').then((m) => ({ default: m.VoiceStudio }))
)
const SegmentStudio = lazy(() =>
  import('./components/studios/SegmentStudio').then((m) => ({ default: m.SegmentStudio }))
)
const MixedStudio = lazy(() =>
  import('./components/studios/mixed/MixedStudio').then((m) => ({ default: m.MixedStudio }))
)
const MixedChatList = lazy(() =>
  import('./components/studios/mixed/MixedChatList').then((m) => ({ default: m.MixedChatList }))
)

function ActiveStudioView() {
  const activeStudio = useAppStore((s) => s.activeStudio)

  switch (activeStudio) {
    case 'mixed':
      return <MixedStudio />
    case 'reasoning':
      return <ReasoningStudio />
    case 'image':
      return <ImageStudio />
    case 'video':
      return <VideoStudio />
    case 'voice':
      return <VoiceStudio />
    case 'segment':
      return <SegmentStudio />
  }
}

function ToastContainer() {
  const toasts = useAppStore((s) => s.toasts)
  const dismissToast = useAppStore((s) => s.dismissToast)

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 pointer-events-none max-w-sm">
      {toasts.map((toast) => {
        const color =
          toast.kind === 'success'
            ? 'var(--status-success)'
            : toast.kind === 'warning'
              ? 'var(--status-warning)'
              : toast.kind === 'error'
                ? 'var(--status-error)'
                : 'var(--accent-sky)'

        const Icon =
          toast.kind === 'success'
            ? CheckCircle2
            : toast.kind === 'warning' || toast.kind === 'error'
              ? AlertCircle
              : Info

        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl border text-xs"
            style={{
              backgroundColor: 'var(--bg-elevated)',
              borderColor: 'var(--border-strong)',
              boxShadow: 'var(--shadow-md)',
              color: 'var(--text-primary)'
            }}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" style={{ color }} />
            <span className="flex-1 leading-snug">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="p-0.5 rounded cursor-pointer shrink-0"
              style={{ color: 'var(--text-muted)' }}
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

export function App() {
  const activeStudio = useAppStore((s) => s.activeStudio)
  const initialize = useAppStore((s) => s.initialize)
  const subscribeEvents = useAppStore((s) => s.subscribeEvents)
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed)
  const inspectorCollapsed = useAppStore((s) => s.inspectorCollapsed)
  const setSidebarCollapsed = useAppStore((s) => s.setSidebarCollapsed)
  const setInspectorCollapsed = useAppStore((s) => s.setInspectorCollapsed)
  const setApiKeyModalOpen = useAppStore((s) => s.setApiKeyModalOpen)
  const setUsageDrawerOpen = useAppStore((s) => s.setUsageDrawerOpen)
  const globalError = useAppStore((s) => s.globalError)
  const clearGlobalError = useAppStore((s) => s.clearGlobalError)
  const [mixedSidebarTab, setMixedSidebarTab] = useState<'chats' | 'assets'>('chats')

  useEffect(() => {
    const unsubscribe = subscribeEvents()
    void initialize()
    return unsubscribe
  }, [initialize, subscribeEvents])

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return

      const key = e.key.toLowerCase()
      if (key === 'b' && !e.shiftKey) {
        e.preventDefault()
        void setSidebarCollapsed(!useAppStore.getState().sidebarCollapsed)
      } else if (key === 'i' && !e.shiftKey) {
        e.preventDefault()
        void setInspectorCollapsed(!useAppStore.getState().inspectorCollapsed)
      } else if (key === 'k' && e.shiftKey) {
        e.preventDefault()
        setApiKeyModalOpen(true)
      } else if (key === 'u' && e.shiftKey) {
        e.preventDefault()
        setUsageDrawerOpen(true)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [setSidebarCollapsed, setInspectorCollapsed, setApiKeyModalOpen, setUsageDrawerOpen])

  return (
    <div
      data-studio={activeStudio}
      className="h-screen w-screen flex flex-col overflow-hidden"
      style={{ backgroundColor: 'var(--bg-canvas)', color: 'var(--text-primary)' }}
    >
      <TopBar />

      {globalError && (
        <div
          className="px-4 py-2 border-b flex items-center justify-between text-xs shrink-0"
          style={{
            backgroundColor: 'var(--status-error-soft)',
            borderColor: 'rgba(239, 68, 68, 0.3)',
            color: 'var(--text-primary)'
          }}
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-3.5 h-3.5" style={{ color: 'var(--status-error)' }} />
            {globalError}
          </span>
          <button
            type="button"
            onClick={clearGlobalError}
            className="p-0.5 rounded cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* 3-Pane Developer Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {!sidebarCollapsed && (
          <div
            className="w-[280px] shrink-0 border-r flex flex-col min-h-0 overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)'
            }}
          >
            {activeStudio === 'mixed' ? (
              <>
                <div
                  className="flex border-b p-1.5 gap-1 shrink-0"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <button
                    type="button"
                    onClick={() => setMixedSidebarTab('chats')}
                    className="flex-1 h-7 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor:
                        mixedSidebarTab === 'chats' ? 'var(--accent-soft)' : 'transparent',
                      color:
                        mixedSidebarTab === 'chats'
                          ? 'var(--accent-sky)'
                          : 'var(--text-secondary)'
                    }}
                  >
                    Chats
                  </button>
                  <button
                    type="button"
                    onClick={() => setMixedSidebarTab('assets')}
                    className="flex-1 h-7 rounded-lg text-xs font-medium cursor-pointer transition-colors"
                    style={{
                      backgroundColor:
                        mixedSidebarTab === 'assets' ? 'var(--accent-soft)' : 'transparent',
                      color:
                        mixedSidebarTab === 'assets'
                          ? 'var(--accent-sky)'
                          : 'var(--text-secondary)'
                    }}
                  >
                    Assets
                  </button>
                </div>
                {mixedSidebarTab === 'chats' ? (
                  <Suspense fallback={null}>
                    <MixedChatList />
                  </Suspense>
                ) : (
                  <SidebarAssets />
                )}
              </>
            ) : (
              <SidebarAssets />
            )}
          </div>
        )}

        <main
          className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
          style={{ backgroundColor: 'var(--bg-canvas)' }}
        >
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {activeStudio !== 'mixed' && <FeedLayoutBar />}
            <Suspense
              fallback={
                <div
                  className="flex-1 flex items-center justify-center text-xs"
                  style={{ color: 'var(--text-muted)' }}
                >
                  Loading...
                </div>
              }
            >
              <ActiveStudioView />
            </Suspense>
          </div>
          {activeStudio !== 'mixed' && <Composer />}
        </main>

        {!inspectorCollapsed && (
          <div
            className="w-[332px] shrink-0 border-l flex flex-col min-h-0 overflow-hidden"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-subtle)'
            }}
          >
            <InspectorPanel />
          </div>
        )}
      </div>

      {/* Overlays */}
      <Suspense fallback={null}>
        <ApiKeyModal />
        <InternalPromptsModal />
        <UsageDrawer />
      </Suspense>
      <ToastContainer />
    </div>
  )
}
