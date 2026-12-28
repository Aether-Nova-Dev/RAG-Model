import {useEffect, useRef, useState} from 'react'
import {BookOpen, FolderOpen, LogIn, LogOut, MessageSquare, Moon, Sun} from 'lucide-react'
import AetherMark from './AetherMark'
import type {Theme} from '../hooks/useTheme'
import type {RagUser} from '../lib/rag-api'

export type TabId = 'courses' | 'collections' | 'ask'

const TABS: {id: TabId; label: string; Icon: typeof BookOpen}[] = [
  {id: 'courses', label: 'Courses', Icon: BookOpen},
  {id: 'collections', label: 'Documents', Icon: FolderOpen},
  {id: 'ask', label: 'Ask AI', Icon: MessageSquare},
]

interface TopBarProps {
  tab: TabId
  onTab: (tab: TabId) => void
  theme: Theme
  onToggleTheme: () => void
  isSignedIn: boolean
  user: RagUser | null
  onSignIn: () => void
  onSignOut: () => void
}

/** Logo, theme, account and the three pages of the panel. */
export default function TopBar({tab, onTab, theme, onToggleTheme, isSignedIn, user, onSignIn, onSignOut}: TopBarProps) {
  const index = TABS.findIndex((t) => t.id === tab)
  const themeLabel = theme === 'dark' ? 'Use light mode' : 'Use dark mode'

  // Left and right arrows move between the pages, as in every tab list.
  function onKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const next = TABS[(index + step + TABS.length) % TABS.length]
    onTab(next.id)
    e.currentTarget.querySelector<HTMLElement>(`#al-tab-${next.id}`)?.focus()
  }

  return (
    <header className="al-top">
      <div className="al-top__row">
        <AetherMark size={30} />
        <strong className="al-top__name">Aether Link</strong>
        <button type="button" className="al-icon-btn" onClick={onToggleTheme} title={themeLabel} aria-label={themeLabel}>
          {theme === 'dark' ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </button>
        {isSignedIn ? (
          <AccountMenu user={user} onSignOut={onSignOut} />
        ) : (
          <button type="button" className="al-btn al-btn--primary al-btn--small" onClick={onSignIn}>
            <LogIn aria-hidden="true" />
            Sign in
          </button>
        )}
      </div>

      <div className="al-tabs" role="tablist" aria-label="Pages" onKeyDown={onKeyDown}>
        <span className="al-tabs__thumb" style={{transform: `translateX(${index * 100}%)`}} aria-hidden="true" />
        {TABS.map(({id, label, Icon}) => (
          <button
            key={id}
            id={`al-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={tab === id}
            tabIndex={tab === id ? 0 : -1}
            className="al-tabs__tab"
            onClick={() => onTab(id)}
          >
            <Icon aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>
    </header>
  )
}

function AccountMenu({user, onSignOut}: {user: RagUser | null; onSignOut: () => void}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const name = user?.full_name || user?.email || 'Your account'

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="al-account" ref={box}>
      <button
        type="button"
        className="al-account__btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={`Account: ${name}`}
        title={name}
      >
        {name.charAt(0).toUpperCase()}
      </button>
      {open && (
        <div className="al-account__menu al-rise">
          <strong>{name}</strong>
          {user?.full_name && user.email && <span>{user.email}</span>}
          <button
            type="button"
            className="al-btn al-btn--small"
            onClick={() => {
              setOpen(false)
              onSignOut()
            }}
          >
            <LogOut aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}
