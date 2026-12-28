import {useEffect, useState} from 'react'
import {ChevronDown, FolderOpen, MessageSquare, MessageSquarePlus, Trash2, X} from 'lucide-react'
import {timeAgo} from '../lib/file-info'

export interface ChatSessionItem {
  id: string
  title: string
  updatedAt: number
  collectionId?: string | null
  collectionName?: string | null
}

interface ChatHistoryProps {
  sessions: ChatSessionItem[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onClose: () => void
}

/** Your earlier chats, in a drawer over the chat. */
export default function ChatHistory({sessions, activeId, onSelect, onNew, onDelete, onClose}: ChatHistoryProps) {
  const [deleting, setDeleting] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const groupMap = new Map<string, {id: string; name: string; items: ChatSessionItem[]}>()
  const general: ChatSessionItem[] = []

  for (const s of sessions) {
    if (s.collectionId) {
      const existing = groupMap.get(s.collectionId)
      if (existing) {
        existing.items.push(s)
      } else {
        groupMap.set(s.collectionId, {
          id: s.collectionId,
          name: s.collectionName || 'Collection',
          items: [s],
        })
      }
    } else {
      general.push(s)
    }
  }
  const groups = Array.from(groupMap.values())

  function toggleGroup(id: string) {
    setCollapsed((prev) => ({...prev, [id]: !prev[id]}))
  }

  function renderItem(s: ChatSessionItem) {
    if (deleting === s.id) {
      return (
        <li key={s.id} className="al-drawer__ask">
          <span>Delete this chat?</span>
          <button type="button" className="al-btn al-btn--small" onClick={() => setDeleting(null)}>
            Keep
          </button>
          <button
            type="button"
            className="al-btn al-btn--small al-btn--danger"
            onClick={() => {
              setDeleting(null)
              onDelete(s.id)
            }}
          >
            Delete
          </button>
        </li>
      )
    }

    return (
      <li key={s.id} className={s.id === activeId ? 'al-drawer__item is-active' : 'al-drawer__item'}>
        <button type="button" className="al-drawer__open" onClick={() => onSelect(s.id)} title={s.title}>
          <MessageSquare aria-hidden="true" />
          <span>
            <strong>{s.title}</strong>
            <small>{timeAgo(new Date(s.updatedAt).toISOString())}</small>
          </span>
        </button>
        <button type="button" className="al-icon-btn al-icon-btn--danger" onClick={() => setDeleting(s.id)} title="Delete chat" aria-label={`Delete chat: ${s.title}`}>
          <Trash2 aria-hidden="true" />
        </button>
      </li>
    )
  }

  return (
    <div className="al-drawer">
      <div className="al-drawer__shade" onClick={onClose} />
      <aside className="al-drawer__panel" role="dialog" aria-label="Chat history">
        <div className="al-section">
          <h2>Your chats</h2>
          <button type="button" className="al-icon-btn" onClick={onClose} title="Close" aria-label="Close chat history">
            <X aria-hidden="true" />
          </button>
        </div>
        <button type="button" className="al-btn al-btn--primary al-btn--wide" onClick={onNew}>
          <MessageSquarePlus aria-hidden="true" />
          New chat
        </button>
        {sessions.length === 0 ? (
          <p className="al-drawer__empty">No saved chats yet.</p>
        ) : (
          <div className="al-drawer__list">
            {groups.map((group) => {
              const isCollapsed = Boolean(collapsed[group.id])
              return (
                <section key={group.id} className="al-drawer__group">
                  <button
                    type="button"
                    className="al-drawer__group-head"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={!isCollapsed}
                  >
                    <ChevronDown
                      className={isCollapsed ? 'al-drawer__chevron is-collapsed' : 'al-drawer__chevron'}
                      aria-hidden="true"
                    />
                    <FolderOpen aria-hidden="true" />
                    <span className="al-drawer__group-name" title={group.name}>
                      {group.name}
                    </span>
                    <small className="al-count">{group.items.length}</small>
                  </button>
                  {!isCollapsed && (
                    <ul className="al-drawer__group-list">{group.items.map(renderItem)}</ul>
                  )}
                </section>
              )
            })}
            {general.length > 0 && (
              <section className="al-drawer__group">
                {groups.length > 0 && <div className="al-drawer__section-label">General</div>}
                <ul className="al-drawer__group-list">{general.map(renderItem)}</ul>
              </section>
            )}
          </div>
        )}
      </aside>
    </div>
  )
}
