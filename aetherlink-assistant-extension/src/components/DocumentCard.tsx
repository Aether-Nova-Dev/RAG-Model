import {useState} from 'react'
import {ChevronDown, CircleAlert, CircleCheck, ExternalLink, Globe, Loader2, Lock, Trash2} from 'lucide-react'
import {fileBadge, fileKind, fileState, formatBytes, formatDate, kindName, timeAgo} from '../lib/file-info'
import type {RagDocument} from '../lib/rag-api'

const STATES = {
  ready: {label: 'Ready', Icon: CircleCheck, text: 'Ready. You can ask questions about it.'},
  working: {label: 'Processing', Icon: Loader2, text: 'Still being read. This can take a minute.'},
  failed: {label: 'Failed', Icon: CircleAlert, text: 'This file could not be read.'},
}

interface DocumentCardProps {
  doc: RagDocument
  collectionName?: string
  onOpen: () => Promise<void>
  onDelete: () => Promise<void>
}

/** One file: name, state, size and age. Click it for all details and actions. */
export default function DocumentCard({doc, collectionName, onOpen, onDelete}: DocumentCardProps) {
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState<'open' | 'delete' | null>(null)
  const state = STATES[fileState(doc)]
  const isPublic = doc.visibility === 'public'
  const canDelete = doc.is_owner !== false

  async function run(action: 'open' | 'delete', job: () => Promise<void>) {
    setBusy(action)
    await job()
    setBusy(null)
    setAsking(false)
  }

  return (
    <li className={open ? 'al-glass al-doc is-open' : 'al-glass al-doc'}>
      <button type="button" className="al-doc__main" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className={`al-doc__icon al-doc__icon--${fileKind(doc.filename)}`} aria-hidden="true">
          {fileBadge(doc.filename)}
        </span>
        <span className="al-doc__text">
          <strong title={doc.filename}>{doc.filename}</strong>
          <span className="al-doc__meta">
            <span className={`al-state al-state--${fileState(doc)}`}>
              <state.Icon className={fileState(doc) === 'working' ? 'al-spin' : undefined} aria-hidden="true" />
              {state.label}
            </span>
            {typeof doc.file_size === 'number' && <span>{formatBytes(doc.file_size)}</span>}
            {doc.created_at && <span>{timeAgo(doc.created_at)}</span>}
          </span>
        </span>
        <ChevronDown className="al-doc__arrow" aria-hidden="true" />
      </button>

      {open && (
        <div className="al-doc__more al-rise">
          <p className={fileState(doc) === 'failed' ? 'al-bad' : 'al-doc__hint'}>
            {fileState(doc) === 'failed' && doc.error_message ? doc.error_message : state.text}
          </p>
          <dl>
            <div>
              <dt>Type</dt>
              <dd>{kindName(doc.filename)}</dd>
            </div>
            {typeof doc.file_size === 'number' && (
              <div>
                <dt>Size</dt>
                <dd>{formatBytes(doc.file_size)}</dd>
              </div>
            )}
            {doc.created_at && (
              <div>
                <dt>Added</dt>
                <dd>{formatDate(doc.created_at)}</dd>
              </div>
            )}
            <div>
              <dt>Who can see it</dt>
              <dd>
                {isPublic ? <Globe aria-hidden="true" /> : <Lock aria-hidden="true" />}
                {isPublic ? 'Everyone' : 'Only you'}
              </dd>
            </div>
            <div className="al-doc__wide">
              <dt>{canDelete ? 'Collection' : 'Owner'}</dt>
              <dd>{canDelete ? (collectionName ?? 'No collection') : 'Shared by another user'}</dd>
            </div>
          </dl>

          {asking ? (
            <div className="al-doc__actions" role="group" aria-label="Delete this file?">
              <span>Delete this file?</span>
              <button type="button" className="al-btn al-btn--small" onClick={() => setAsking(false)} disabled={busy !== null}>
                Keep it
              </button>
              <button type="button" className="al-btn al-btn--small al-btn--danger" onClick={() => run('delete', onDelete)} disabled={busy !== null}>
                {busy === 'delete' && <Loader2 className="al-spin" aria-hidden="true" />}
                Delete
              </button>
            </div>
          ) : (
            <div className="al-doc__actions">
              <button type="button" className="al-btn al-btn--small al-btn--primary" onClick={() => run('open', onOpen)} disabled={busy !== null}>
                {busy === 'open' ? <Loader2 className="al-spin" aria-hidden="true" /> : <ExternalLink aria-hidden="true" />}
                Open file
              </button>
              {canDelete && (
                <button type="button" className="al-icon-btn al-icon-btn--danger" onClick={() => setAsking(true)} title="Delete file" aria-label={`Delete ${doc.filename}`}>
                  <Trash2 aria-hidden="true" />
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  )
}
