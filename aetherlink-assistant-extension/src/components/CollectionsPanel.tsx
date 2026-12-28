import {useCallback, useEffect, useRef, useState} from 'react'
import {Check, FileSearch, FolderPlus, Info, Loader2, Pencil, RefreshCw, Search, Trash2, TriangleAlert, Upload, X} from 'lucide-react'
import DocumentCard from './DocumentCard'
import SignInCard from './SignInCard'
import {ACCEPTED_FILES} from '../lib/file-check'
import {fileState, formatBytes} from '../lib/file-info'
import {
  deleteCollection,
  deleteDocument,
  fetchDocuments,
  openDocumentInTab,
  renameCollection,
  uploadLocalFile,
  type RagCollection,
  type RagDocument,
} from '../lib/rag-api'

const CHECK_AGAIN_MS = 5000

interface CollectionsPanelProps {
  isSignedIn: boolean
  onSignIn: () => void
  collections: RagCollection[]
  selectedCollectionId: string
  onSelectCollection: (id: string) => void
  onCreateCollection: (name: string) => Promise<void>
  onRefreshCollections: () => Promise<void>
}

const messageOf = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

/** All files, by collection, with search, details and upload. */
export function CollectionsPanel({
  isSignedIn, onSignIn, collections, selectedCollectionId, onSelectCollection, onCreateCollection, onRefreshCollections,
}: CollectionsPanelProps) {
  const [docs, setDocs] = useState<RagDocument[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [visibility, setVisibility] = useState<'private' | 'public'>('private')
  const [uploading, setUploading] = useState('')
  const [note, setNote] = useState<{text: string; bad?: boolean} | null>(null)
  const [query, setQuery] = useState('')
  const [edit, setEdit] = useState<'create' | 'rename' | 'delete' | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const latest = useRef(0) // answers of an older collection are ignored

  const load = useCallback(
    async (quiet = false) => {
      if (!isSignedIn) return
      const request = ++latest.current
      if (!quiet) setLoading(true)
      try {
        const list = await fetchDocuments(selectedCollectionId || undefined)
        if (request === latest.current) setDocs(list)
      } catch (err) {
        if (request !== latest.current || quiet) return
        setDocs((old) => old ?? [])
        setNote({text: messageOf(err, 'Your files could not be loaded.'), bad: true})
      } finally {
        if (request === latest.current) setLoading(false)
      }
    },
    [isSignedIn, selectedCollectionId],
  )

  useEffect(() => {
    setDocs(null)
    setEdit(null)
    void load()
  }, [load])

  // While a file is being read, look again by itself, so "Ready" appears without a refresh.
  const isWorking = !!docs?.some((doc) => fileState(doc) === 'working')
  useEffect(() => {
    if (!isWorking) return
    const timer = window.setInterval(() => void load(true), CHECK_AGAIN_MS)
    return () => window.clearInterval(timer)
  }, [isWorking, load])

  if (!isSignedIn) {
    return (
      <div className="al-page">
        <SignInCard text="See your files, their details and your collections here." onSignIn={onSignIn} />
      </div>
    )
  }

  async function upload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setNote(null)
    setUploading(file.name)
    try {
      const result = await uploadLocalFile(file, visibility, selectedCollectionId || undefined)
      setNote({text: result === 'Duplicate' ? `You already have ${file.name}.` : `${file.name} was uploaded.`})
      await Promise.all([load(true), onRefreshCollections()])
    } catch (err) {
      setNote({text: messageOf(err, 'The upload did not work.'), bad: true})
    } finally {
      setUploading('')
    }
  }

  const selected = collections.find((c) => c.id === selectedCollectionId)
  const words = query.trim().toLowerCase()
  const shown = (docs ?? []).filter((doc) => doc.filename.toLowerCase().includes(words))
  const size = (docs ?? []).reduce((sum, doc) => sum + (doc.file_size ?? 0), 0)

  return (
    <div className="al-page al-stack">
      <div className="al-chips" role="group" aria-label="Collections">
        <button type="button" className="al-chip" aria-pressed={!selected} onClick={() => onSelectCollection('')}>
          All files
        </button>
        {collections.map((c) => (
          <button key={c.id} type="button" className="al-chip" aria-pressed={c.id === selectedCollectionId} onClick={() => onSelectCollection(c.id)} title={c.name}>
            <span>{c.name}</span>
            {typeof c.document_count === 'number' && <small>{c.document_count}</small>}
          </button>
        ))}
        <button type="button" className="al-chip al-chip--new" onClick={() => setEdit('create')}>
          <FolderPlus aria-hidden="true" />
          New
        </button>
      </div>

      {(edit === 'create' || edit === 'rename') && (
        <NameForm
          key={edit}
          label={edit === 'create' ? 'Name of the new collection' : 'New name'}
          start={edit === 'rename' ? (selected?.name ?? '') : ''}
          onCancel={() => setEdit(null)}
          onSave={async (name) => {
            try {
              if (edit === 'create') await onCreateCollection(name)
              else {
                await renameCollection(selectedCollectionId, name)
                await onRefreshCollections()
              }
              setEdit(null)
            } catch (err) {
              setNote({text: messageOf(err, 'The name could not be saved.'), bad: true})
            }
          }}
        />
      )}

      {edit === 'delete' && selected && (
        <div className="al-note al-ask" role="group" aria-label={`Delete ${selected.name}?`}>
          <span>
            Delete the collection <strong>{selected.name}</strong>?
          </span>
          <button type="button" className="al-btn al-btn--small" onClick={() => setEdit(null)}>
            Keep it
          </button>
          <button
            type="button"
            className="al-btn al-btn--small al-btn--danger"
            onClick={async () => {
              try {
                await deleteCollection(selected.id)
                onSelectCollection('')
                await onRefreshCollections()
              } catch (err) {
                setNote({text: messageOf(err, 'The collection could not be deleted.'), bad: true})
              }
              setEdit(null)
            }}
          >
            Delete
          </button>
        </div>
      )}

      <div className="al-section">
        <h2>
          <span className="al-section__name">{selected?.name ?? 'All files'}</span>
          {docs && (
            <span className="al-count">
              {docs.length}
              {size > 0 && ` · ${formatBytes(size)}`}
            </span>
          )}
        </h2>
        <div className="al-section__tools">
          {selected && (
            <>
              <button type="button" className="al-icon-btn" onClick={() => setEdit('rename')} title="Rename collection" aria-label="Rename collection">
                <Pencil aria-hidden="true" />
              </button>
              <button type="button" className="al-icon-btn al-icon-btn--danger" onClick={() => setEdit('delete')} title="Delete collection" aria-label="Delete collection">
                <Trash2 aria-hidden="true" />
              </button>
            </>
          )}
          <button type="button" className="al-icon-btn" onClick={() => void load()} disabled={loading} title="Refresh" aria-label="Refresh files">
            <RefreshCw className={loading ? 'al-spin' : undefined} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="al-upload">
        <input ref={fileInput} type="file" accept={ACCEPTED_FILES} hidden onChange={upload} />
        <button type="button" className="al-btn al-btn--primary" onClick={() => fileInput.current?.click()} disabled={!!uploading}>
          {uploading ? <Loader2 className="al-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
          {uploading ? 'Uploading…' : 'Upload a file'}
        </button>
        <div className="al-switch" role="radiogroup" aria-label="Who can see the new file">
          {(['private', 'public'] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={visibility === v} onClick={() => setVisibility(v)} title={v === 'private' ? 'Only you can see it' : 'Everyone can see it'}>
              {v === 'private' ? 'Private' : 'Public'}
            </button>
          ))}
        </div>
      </div>

      {(uploading || note) && (
        <p className={note?.bad && !uploading ? 'al-note al-note--error' : 'al-note'} role="status">
          {uploading ? <Loader2 className="al-spin" aria-hidden="true" /> : note?.bad ? <TriangleAlert aria-hidden="true" /> : <Info aria-hidden="true" />}
          {uploading ? `Uploading ${uploading}…` : note?.text}
        </p>
      )}

      {docs && docs.length > 3 && (
        <label className="al-search">
          <Search aria-hidden="true" />
          <input className="al-field" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search your files" aria-label="Search your files" />
        </label>
      )}

      {!docs ? (
        <div className="al-stack" aria-label="Loading files" role="status">
          {[0, 1, 2].map((i) => (
            <span key={i} className="al-glass al-skeleton" />
          ))}
        </div>
      ) : shown.length === 0 ? (
        <div className="al-glass al-empty al-rise">
          <span className="al-empty__icon">
            <FileSearch aria-hidden="true" />
          </span>
          <h2>{words ? 'No file with this name' : 'No files here yet'}</h2>
          <p>{words ? 'Try another word.' : 'Upload a file, or send files from the Courses page.'}</p>
        </div>
      ) : (
        <ul className="al-docs">
          {shown.map((doc) => (
            <DocumentCard
              key={doc.id}
              doc={doc}
              collectionName={collections.find((c) => c.id === doc.collection_id)?.name}
              onOpen={async () => {
                try {
                  await openDocumentInTab(doc.id)
                } catch (err) {
                  setNote({text: messageOf(err, 'The file could not be opened.'), bad: true})
                }
              }}
              onDelete={async () => {
                try {
                  await deleteDocument(doc.id)
                  setDocs((old) => (old ?? []).filter((d) => d.id !== doc.id))
                  setNote({text: `${doc.filename} was deleted.`})
                  await onRefreshCollections()
                } catch (err) {
                  setNote({text: messageOf(err, 'The file could not be deleted.'), bad: true})
                }
              }}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function NameForm({label, start, onSave, onCancel}: {label: string; start: string; onSave: (name: string) => Promise<void>; onCancel: () => void}) {
  const [name, setName] = useState(start)
  const [saving, setSaving] = useState(false)
  const clean = name.trim()

  return (
    <form
      className="al-picker__row al-rise"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!clean || clean === start) return onCancel()
        setSaving(true)
        await onSave(clean)
        setSaving(false)
      }}
    >
      <input
        autoFocus
        className="al-field"
        value={name}
        maxLength={100}
        aria-label={label}
        placeholder={label}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancel()
        }}
      />
      <button type="submit" className="al-icon-btn al-picker__ok" disabled={saving || !clean} title="Save" aria-label="Save">
        <Check aria-hidden="true" />
      </button>
      <button type="button" className="al-icon-btn" onClick={onCancel} title="Cancel" aria-label="Cancel">
        <X aria-hidden="true" />
      </button>
    </form>
  )
}
