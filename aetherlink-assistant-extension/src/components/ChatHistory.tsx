import {useEffect, useState} from 'react'
import {MessageSquare, MessageSquarePlus, Trash2, X} from 'lucide-react'
import {timeAgo} from '../lib/file-info'

interface ChatHistoryProps {
  sessions: {id: string; title: string; updatedAt: number}[]
  activeId: string | null
  onSelect: (id: string) => void
  onNew: () => void
  onDelete: (id: string) => void
  onClose: () => void
}

/** Your earlier chats, in a drawer over the chat. */
export default function ChatHistory({sessions, activeId, onSelect, onNew, onDelete, onClose}: ChatHistoryProps) {
  const [deleting, setDeleting] = useState<string | null>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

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
          <ul className="al-drawer__list">
            {sessions.map((s) =>
              deleting === s.id ? (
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
              ) : (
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
              ),
            )}
          </ul>
        )}
      </aside>
    </div>
  )
}
