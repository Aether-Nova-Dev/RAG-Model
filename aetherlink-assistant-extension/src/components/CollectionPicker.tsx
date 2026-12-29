import {useState} from 'react'
import {Check, ChevronDown, FolderOpen, FolderPlus, Lock, X} from 'lucide-react'
import type {RagCollection} from '../lib/rag-api'

interface CollectionPickerProps {
  label: string
  /** What "no collection" means here. */
  emptyLabel: string
  collections: RagCollection[]
  value: string
  onChange: (id: string) => void
  /** Leave out to only choose, not create. */
  onCreate?: (name: string) => Promise<void>
  disabled?: boolean
  lockedHint?: string
}

/** Choose a collection, or make a new one in the same place. */
export default function CollectionPicker({
  label,
  emptyLabel,
  collections,
  value,
  onChange,
  onCreate,
  disabled = false,
  lockedHint,
}: CollectionPickerProps) {
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim() || !onCreate) return
    setSaving(true)
    await onCreate(name.trim())
    setSaving(false)
    setName('')
    setCreating(false)
  }

  if (creating && !disabled) {
    return (
      <form className="al-picker" onSubmit={submit}>
        <span className="al-picker__label">New collection</span>
        <div className="al-picker__row">
          <input
            autoFocus
            className="al-field"
            value={name}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setCreating(false)
            }}
            placeholder="For example SENG301"
            aria-label="Name of the new collection"
          />
          <button type="submit" className="al-icon-btn al-picker__ok" disabled={saving || !name.trim()} title="Create" aria-label="Create collection">
            <Check aria-hidden="true" />
          </button>
          <button type="button" className="al-icon-btn" onClick={() => setCreating(false)} title="Cancel" aria-label="Cancel">
            <X aria-hidden="true" />
          </button>
        </div>
      </form>
    )
  }

  const validCollections = collections.filter((c): c is RagCollection & {id: string} => Boolean(c.id))

  return (
    <div className="al-picker">
      <span className="al-picker__label">{label}</span>
      <div className="al-picker__row">
        <label className={disabled ? 'al-select is-disabled' : 'al-select'} title={disabled ? lockedHint : undefined}>
          {disabled ? (
            <Lock className="al-select__icon" aria-hidden="true" />
          ) : (
            <FolderOpen className="al-select__icon" aria-hidden="true" />
          )}
          <select
            className="al-field"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value)}
            aria-label={label}
          >
            <option value="">{emptyLabel}</option>
            {validCollections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {!disabled && <ChevronDown className="al-select__arrow" aria-hidden="true" />}
        </label>
        {onCreate && !disabled && (
          <button type="button" className="al-icon-btn al-picker__new" onClick={() => setCreating(true)} title="New collection" aria-label="New collection">
            <FolderPlus aria-hidden="true" />
          </button>
        )}
      </div>
      {disabled && lockedHint && <p className="al-picker__hint">{lockedHint}</p>}
    </div>
  )
}
