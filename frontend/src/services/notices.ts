// What happened in this visit, shown in the list behind the bell.
// Kept in memory only: file names never stay in the browser, and signing out clears the list.

export interface Notice {
  id: number;
  tone: 'success' | 'error' | 'info';
  title: string;
  message?: string;
  /** Opens what the notice is about, for example the document. */
  onOpen?: () => void;
  at: string;
  read: boolean;
}

const MAX_NOTICES = 30;
let notices: Notice[] = [];
let nextId = 1;
const listeners = new Set<() => void>();

function set(next: Notice[]): void {
  notices = next;
  listeners.forEach((listener) => listener());
}

export const getNotices = (): Notice[] => notices;

export function subscribeNotices(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function addNotice(notice: Pick<Notice, 'tone' | 'title' | 'message' | 'onOpen'>): void {
  set([{ ...notice, id: nextId++, at: new Date().toISOString(), read: false }, ...notices].slice(0, MAX_NOTICES));
}

export function markNoticesRead(): void {
  if (notices.some((n) => !n.read)) set(notices.map((n) => (n.read ? n : { ...n, read: true })));
}

export function clearNotices(): void {
  if (notices.length) set([]);
}
