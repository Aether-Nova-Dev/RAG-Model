import {useEffect, useRef, useState, type ReactNode} from 'react'
import {ArrowUpRight, ChevronDown, FileText, History, MessageSquarePlus, SlidersHorizontal} from 'lucide-react'
import AetherMark from './AetherMark'
import ChatHistory from './ChatHistory'
import ChatMessage, {type ChatItem} from './ChatMessage'
import CollectionPicker from './CollectionPicker'
import SignInCard from './SignInCard'
import {fileState} from '../lib/file-info'
import type {RagCollection, RagDocument} from '../lib/rag-api'

export type ChatVisibility = 'all' | 'private' | 'public'

const VISIBILITY_LABELS: Record<ChatVisibility, string> = {all: 'All', private: 'Private', public: 'Public'}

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
  selectedDocumentId: string
  onSelectDocument: (id: string) => void
  visibility: ChatVisibility
  onVisibility: (value: ChatVisibility) => void
  messages: ChatItem[]
  asking: boolean
  onAsk: (text: string) => void
  sessions: {id: string; title: string; updatedAt: number}[]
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
  const {messages, asking, collections, selectedCollectionId, documents, selectedDocumentId, visibility} = props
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

  const place =
    documents.find((d) => d.id === selectedDocumentId)?.filename ??
    collections.find((c) => c.id === selectedCollectionId)?.name ??
    'All files'

  return (
    <div className="al-ask-page">
      <div className="al-ask-bar">
        <button type="button" className="al-icon-btn" onClick={() => props.onHistory(true)} title="Your chats" aria-label="Your chats">
          <History aria-hidden="true" />
        </button>
        <button type="button" className="al-scope" onClick={() => setScopeOpen((v) => !v)} aria-expanded={scopeOpen} title="Choose where to look for the answer">
          <SlidersHorizontal aria-hidden="true" />
          <span>
            Ask in <strong>{place}</strong>
            {visibility !== 'all' && ` · ${VISIBILITY_LABELS[visibility]}`}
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
            emptyLabel="All files"
            collections={collections}
            value={selectedCollectionId}
            onChange={props.onSelectCollection}
          />
          <div className="al-picker">
            <span className="al-picker__label">File</span>
            <label className="al-select">
              <FileText className="al-select__icon" aria-hidden="true" />
              <select className="al-field" value={selectedDocumentId} onChange={(e) => props.onSelectDocument(e.target.value)} aria-label="File">
                <option value="">Every file here</option>
                {documents
                  .filter(
                    (d) =>
                      fileState(d) === 'ready' &&
                      (visibility === 'all' || (d.visibility ?? 'private') === visibility),
                  )
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.filename}
                    </option>
                  ))}
              </select>
              <ChevronDown className="al-select__arrow" aria-hidden="true" />
            </label>
          </div>
          <div className="al-switch al-switch--wide" role="radiogroup" aria-label="Which files">
            {(['all', 'private', 'public'] as const).map((v) => (
              <button key={v} type="button" role="radio" aria-checked={visibility === v} onClick={() => props.onVisibility(v)}>
                {VISIBILITY_LABELS[v]}
              </button>
            ))}
          </div>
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
