const STORAGE_KEY = 'aetherButtonTop'
const DRAG_START_PX = 5
const KEY_STEP = 4

export function isExtensionContextValid(): boolean {
  return typeof chrome !== 'undefined' && Boolean(chrome.runtime?.id)
}

// Percent of the window height. The button stays clear of the page corners, where sites put their own.
const clamp = (top: number) => Math.min(88, Math.max(12, top))

/** Lets the button move up and down on the right edge. Its place is the same on every page. */
export default function makeMovable(container: HTMLElement, button: HTMLElement, onClick: () => void): void {
  let top = 58
  let start: {y: number; top: number} | null = null
  let dragged = false

  const place = (next: number) => {
    top = clamp(next)
    container.style.setProperty('--top', `${top}%`)
  }
  const save = () => {
    if (!isExtensionContextValid()) return
    try {
      const pending = chrome.storage.local.set({[STORAGE_KEY]: top})
      if (pending && typeof pending.catch === 'function') {
        void pending.catch(() => {})
      }
    } catch {
      // Extension context invalidated on a stale tab; ignore.
    }
  }

  if (isExtensionContextValid()) {
    try {
      const pending = chrome.storage.local.get(STORAGE_KEY)
      if (pending && typeof pending.then === 'function') {
        pending
          .then((saved) => {
            if (typeof saved?.[STORAGE_KEY] === 'number') place(saved[STORAGE_KEY])
          })
          .catch(() => {})
      }
    } catch {
      // Extension context invalidated; keep default position.
    }
  }

  button.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    start = {y: e.clientY, top}
    dragged = false
  })
  button.addEventListener('pointermove', (e) => {
    if (!start) return
    const distance = e.clientY - start.y
    if (!dragged && Math.abs(distance) < DRAG_START_PX) return
    if (!dragged) {
      dragged = true
      button.setPointerCapture(e.pointerId)
      container.classList.add('is_moving')
    }
    place(start.top + (distance / window.innerHeight) * 100)
  })
  const end = () => {
    if (start && dragged) save()
    start = null
    container.classList.remove('is_moving')
  }
  button.addEventListener('pointerup', end)
  button.addEventListener('pointercancel', end)
  button.addEventListener('lostpointercapture', end)

  // With the keyboard: arrow up and down.
  button.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
    e.preventDefault()
    place(top + (e.key === 'ArrowUp' ? -KEY_STEP : KEY_STEP))
    save()
  })

  button.addEventListener('click', () => {
    if (!dragged) onClick()
    dragged = false
  })
}
