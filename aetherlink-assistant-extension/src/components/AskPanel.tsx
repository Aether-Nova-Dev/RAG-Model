import {useEffect, useRef, useState, type ReactNode} from 'react'
import {ArrowUpRight, ChevronDown, FileText, History, Lock, MessageSquarePlus, SlidersHorizontal} from 'lucide-react'
import AetherMark from './AetherMark'
import ChatHistory, {type ChatSessionItem} from './ChatHistory'
import ChatMessage, {type ChatItem} from './ChatMessage'
import CollectionPicker from './CollectionPicker'
import SignInCard from './SignInCard'
import {fileState} from '../lib/file-info'
import type {RagCollection, RagDocument} from '../lib/rag-api'

const QUICK_QUESTIONS = [
  'Give me a short summary of my files',
  'Make 5 exam questions with answers',
  'Explain the main ideas in easy words',
]

interface AskPanelProps {
  isSignedIn: boolean
  onSignIn: () => void
  firstName: string
  collections: RagCollection[]
  selectedCollectionId: string
  onSelectCollection: (id: string) => void
  documents: RagDocument[]
  selectedDocumentIds: string[]
  onChangeSelectedDocuments: (ids: string[]) => void
  isCollectionLocked: boolean
  messages: ChatItem[]
  asking: boolean
  onAsk: (text: string) => void
  sessions: ChatSessionItem[]
  activeSessionId: string | null
  historyOpen: boolean
  onHistory: (open: boolean) => void
  onSelectSession: (id: string) => void
  onNewChat: () => void
  onDeleteSession: (id: string) => void
  /** The box to type and talk, at the bottom. */
  composer: ReactNode
}

/** Ask questions about your files. */
export default function AskPanel(props: AskPanelProps) {
  const {
    messages,
    asking,
    collections,
    selectedCollectionId,
    documents,
    selectedDocumentIds,
    isCollectionLocked,
  } = props
  const [scopeOpen, setScopeOpen] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  // Always show the newest message.
  useEffect(() => {
    const list = listRef.current
    if (list && messages.length > 0) list.scrollTo({top: list.scrollHeight, behavior: 'smooth'})
  }, [messages, asking])

  // The live voice bar makes the list smaller: stay at the newest message then too.
  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const observer = new ResizeObserver(() => {
      if (list.querySelector('.al-msg, .al-msg-you')) list.scrollTo({top: list.scrollHeight})
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [props.isSignedIn])

  if (!props.isSignedIn) {
    return (
      <div className="al-page">
        <SignInCard text="Ask questions about your course files and get answers from them." onSignIn={props.onSignIn} />
      </div>
    )
  }

  const readyPrivateDocs = documents.filter(
    (d) => fileState(d) === 'ready' && (d.visibility ?? 'private') === 'private',
  )
  const colName = collections.find((c) => c.id === selectedCollectionId)?.name ?? ''
  const selectedDocs = readyPrivateDocs.filter((d) => selectedDocumentIds.includes(d.id))

  let place = 'All private files'
  if (selectedCollectionId) {
    if (selectedDocs.length === 1) {
      place = selectedDocs[0].filename
    } else if (selectedDocs.length > 1) {
      place = `${colName || 'Collection'} · ${selectedDocs.length} files`
    } else {
      place = colName || 'Selected collection'
    }
  }

  const lockedHint = selectedCollectionId
    ? `Locked to ${colName || 'this collection'}. Start a new chat to switch collections.`
    : 'Start a new chat to scope to a collection.'

  return (
    <div className="al-ask-page">
      <div className="al-ask-bar">
        <button type="button" className="al-icon-btn" onClick={() => props.onHistory(true)} title="Your chats" aria-label="Your chats">
          <History aria-hidden="true" />
        </button>
        <button type="button" className="al-scope" onClick={() => setScopeOpen((v) => !v)} aria-expanded={scopeOpen} title="Choose where to look for the answer">
          <SlidersHorizontal aria-hidden="true" />
          {isCollectionLocked && selectedCollectionId && <Lock className="al-scope__lock" aria-hidden="true" />}
          <span>
            Ask in <strong>{place}</strong>
          </span>
          <ChevronDown aria-hidden="true" />
        </button>
        <button type="button" className="al-icon-btn" onClick={props.onNewChat} title="New chat" aria-label="New chat">
          <MessageSquarePlus aria-hidden="true" />
        </button>
      </div>

      {scopeOpen && (
        <div className="al-scope-panel al-rise">
          <CollectionPicker
            label="Collection"
            emptyLabel="All private files"
            collections={collections}
            value={selectedCollectionId}
            onChange={props.onSelectCollection}
            disabled={isCollectionLocked}
            lockedHint={lockedHint}
          />
          {selectedCollectionId && (
            <div className="al-picker">
              <span className="al-picker__label">
                Files{selectedDocs.length > 0 ? ` (${selectedDocs.length} selected)` : ''}
              </span>
              <div className="al-file-list" role="group" aria-label={`Files in ${colName || 'collection'}`}>
                <label className={selectedDocumentIds.length === 0 ? 'al-file-check is-checked' : 'al-file-check'}>
                  <input
                    type="checkbox"
                    checked={selectedDocumentIds.length === 0}
                    onChange={() => props.onChangeSelectedDocuments([])}
                  />
                  <FileText aria-hidden="true" />
                  <span>All files in {colName || 'collection'}</span>
                </label>
                {readyPrivateDocs.map((d) => {
                  const checked = selectedDocumentIds.includes(d.id)
                  return (
                    <label
                      key={d.id}
                      className={checked ? 'al-file-check is-checked' : 'al-file-check'}
                      title={d.filename}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          if (checked) {
                            props.onChangeSelectedDocuments(selectedDocumentIds.filter((id) => id !== d.id))
                          } else {
                            props.onChangeSelectedDocuments([...selectedDocumentIds, d.id])
                          }
                        }}
                      />
                      <FileText aria-hidden="true" />
                      <span>{d.filename}</span>
                    </label>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="al-page al-chat" ref={listRef}>
        {messages.length === 0 ? (
          <div className="al-welcome al-rise">
            <AetherMark size={52} />
            <h2>{props.firstName ? `Hi ${props.firstName}, what do you want to learn?` : 'What do you want to learn?'}</h2>
            <p>Ask anything about your files.</p>
            <div className="al-welcome__quick">
              {QUICK_QUESTIONS.map((question) => (
                <button key={question} type="button" className="al-glass" onClick={() => props.onAsk(question)} disabled={asking}>
                  {question}
                  <ArrowUpRight aria-hidden="true" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => <ChatMessage key={m.id} message={m} />)
        )}
        {asking && (
          <div className="al-msg al-rise" role="status">
            <AetherMark size={26} />
            <span className="al-thinking">
              Looking in your files
              <i />
              <i />
              <i />
            </span>
          </div>
        )}
      </div>

      <div className="al-composer-area">{props.composer}</div>

      {props.historyOpen && (
        <ChatHistory
          sessions={props.sessions}
          activeId={props.activeSessionId}
          onSelect={props.onSelectSession}
          onNew={props.onNewChat}
          onDelete={props.onDeleteSession}
          onClose={() => props.onHistory(false)}
        />
      )}
    </div>
  )
}
