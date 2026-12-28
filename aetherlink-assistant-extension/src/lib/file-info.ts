import type {RagDocument} from './rag-api'

export type FileKind = 'pdf' | 'word' | 'slides' | 'sheet' | 'image' | 'text' | 'file'

const KINDS: Record<string, FileKind> = {
  pdf: 'pdf',
  doc: 'word', docx: 'word',
  ppt: 'slides', pptx: 'slides',
  xls: 'sheet', xlsx: 'sheet', csv: 'sheet',
  png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', tif: 'image', tiff: 'image',
  txt: 'text', md: 'text', xml: 'text', json: 'text',
}

const KIND_NAMES: Record<FileKind, string> = {
  pdf: 'PDF document',
  word: 'Word document',
  slides: 'Presentation',
  sheet: 'Spreadsheet',
  image: 'Image',
  text: 'Text file',
  file: 'File',
}

const extensionOf = (filename: string) => (filename.includes('.') ? filename.split('.').pop()!.toLowerCase() : '')

export function fileKind(filename: string): FileKind {
  return KINDS[extensionOf(filename)] ?? 'file'
}

/** The short text on the file icon, for example PDF or DOCX. */
export function fileBadge(filename: string): string {
  return extensionOf(filename).slice(0, 4).toUpperCase() || 'FILE'
}

export function kindName(filename: string): string {
  return KIND_NAMES[fileKind(filename)]
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'})
}

export function timeAgo(iso: string, now = Date.now()): string {
  const minutes = Math.round((now - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days === 1) return 'yesterday'
  return days < 30 ? `${days} days ago` : formatDate(iso)
}

export type FileState = 'ready' | 'working' | 'failed'

export function fileState(doc: RagDocument): FileState {
  if (doc.status === 'indexed') return 'ready'
  return doc.status === 'failed' ? 'failed' : 'working'
}
