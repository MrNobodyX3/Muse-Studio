import { useMemo, useRef, useState } from 'react'
import { MessageSquare, Pencil, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import { useAppStore } from '../../../store/useAppStore'

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diffMs / 60000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h`
  const days = Math.floor(hrs / 24)
  if (days < 7) return `${days}d`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function MixedChatList() {
  const activeProject = useAppStore((s) => s.activeProject)
  const mixedChats = useAppStore((s) => s.mixedChats)
  const activeMixedChatId = useAppStore((s) => s.activeMixedChatId)
  const createMixedChat = useAppStore((s) => s.createMixedChat)
  const selectMixedChat = useAppStore((s) => s.selectMixedChat)
  const renameMixedChat = useAppStore((s) => s.renameMixedChat)
  const deleteMixedChat = useAppStore((s) => s.deleteMixedChat)

  const [search, setSearch] = useState('')
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const renameHandledRef = useRef(false)

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = mixedChats.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    if (!q) return list
    return list.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.lastMessagePreview.toLowerCase().includes(q)
    )
  }, [mixedChats, search])

  const startRename = (id: string, currentTitle: string) => {
    renameHandledRef.current = false
    setRenamingId(id)
    setRenameDraft(currentTitle)
  }

  const commitRename = (id: string, originalTitle: string) => {
    if (renameHandledRef.current) return
    renameHandledRef.current = true
    const next = renameDraft.trim()
    setRenamingId(null)
    if (next && next !== originalTitle) {
      void renameMixedChat(id, next)
    }
  }

  const cancelRename = () => {
    renameHandledRef.current = true
    setRenamingId(null)
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
      {/* Header + New Chat */}
      <div className="p-3 space-y-2 border-b shrink-0" style={{ borderColor: 'var(--border-subtle)' }}>
        <button
          type="button"
          disabled={!activeProject}
          onClick={() => void createMixedChat()}
          className="w-full h-8 px-3 rounded-lg text-xs font-medium text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
          style={{ backgroundColor: 'var(--accent-primary)' }}
        >
          <Plus className="w-3.5 h-3.5" />
          New Chat
        </button>

        {mixedChats.length > 0 && (
          <div className="relative">
            <Search
              className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats..."
              className="w-full h-7 pl-8 pr-2.5 rounded-lg border text-xs outline-none"
              style={{
                backgroundColor: 'var(--bg-input)',
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-primary)'
              }}
            />
          </div>
        )}
      </div>

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {!activeProject ? (
          <div className="h-40 flex flex-col items-center justify-center text-center px-3 gap-2">
            <Sparkles className="w-6 h-6" style={{ color: 'var(--text-muted)' }} />
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              Open a project to start Mixed Spark chats.
            </p>
          </div>
        ) : filteredChats.length === 0 ? (
          <div className="h-40 flex flex-col items-center justify-center text-center px-3 gap-2">
            <MessageSquare className="w-6 h-6" style={{ color: 'var(--text-muted)' }} />
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              {mixedChats.length === 0 ? 'No chats yet. Start a new thread!' : 'No matching chats.'}
            </p>
          </div>
        ) : (
          filteredChats.map((chat) => {
            const isActive = chat.id === activeMixedChatId
            const isRenaming = renamingId === chat.id

            return (
              <div
                key={chat.id}
                onClick={() => {
                  if (!isRenaming) void selectMixedChat(chat.id)
                }}
                className="group rounded-lg px-2.5 py-2 border cursor-pointer transition-colors"
                style={{
                  backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
                  borderColor: isActive ? 'var(--accent-border)' : 'transparent'
                }}
              >
                <div className="flex items-center justify-between gap-1.5">
                  {isRenaming ? (
                    <input
                      type="text"
                      autoFocus
                      value={renameDraft}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          commitRename(chat.id, chat.title)
                        } else if (e.key === 'Escape') {
                          e.preventDefault()
                          cancelRename()
                        }
                      }}
                      onBlur={() => commitRename(chat.id, chat.title)}
                      className="min-w-0 flex-1 text-xs px-1.5 py-0.5 rounded border outline-none"
                      style={{
                        backgroundColor: 'var(--bg-input)',
                        borderColor: 'var(--accent-border)',
                        color: 'var(--text-primary)'
                      }}
                    />
                  ) : (
                    <span
                      className="text-xs font-medium truncate flex-1"
                      style={{ color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)' }}
                      title={chat.title}
                      onDoubleClick={(e) => {
                        e.stopPropagation()
                        startRename(chat.id, chat.title)
                      }}
                    >
                      {chat.title}
                    </span>
                  )}

                  {!isRenaming && (
                    <div className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        title="Rename chat"
                        onClick={(e) => {
                          e.stopPropagation()
                          startRename(chat.id, chat.title)
                        }}
                        className="p-1 rounded hover:opacity-80 cursor-pointer"
                        style={{ color: 'var(--text-muted)' }}
                      >
                        <Pencil className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        title="Delete chat"
                        onClick={(e) => {
                          e.stopPropagation()
                          void deleteMixedChat(chat.id)
                        }}
                        className="p-1 rounded hover:opacity-80 cursor-pointer"
                        style={{ color: 'var(--status-error)' }}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                </div>

                {chat.lastMessagePreview && (
                  <p
                    className="text-[11px] truncate mt-0.5"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {chat.lastMessagePreview}
                  </p>
                )}

                <div
                  className="flex items-center justify-between text-[10px] mt-1 font-mono tabular-nums"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>{chat.messageCount} msgs</span>
                  <span>{formatRelativeTime(chat.updatedAt)}</span>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
