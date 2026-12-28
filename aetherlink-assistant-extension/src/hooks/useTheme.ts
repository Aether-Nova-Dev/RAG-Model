import {useCallback, useEffect, useState} from 'react'

export type Theme = 'light' | 'dark'

const KEY = 'aether.extension.theme'
const system = () => window.matchMedia('(prefers-color-scheme: dark)')

function savedTheme(): Theme | null {
  try {
    const saved = localStorage.getItem(KEY)
    return saved === 'light' || saved === 'dark' ? saved : null
  } catch {
    return null
  }
}

function show(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
}

/** Put the right theme on the page before the first paint, so it never flashes. */
export function applySavedTheme() {
  show(savedTheme() ?? (system().matches ? 'dark' : 'light'))
}

/** Light or dark. It follows the computer until the person chooses one; the choice is remembered. */
export function useTheme(): {theme: Theme; toggle: () => void} {
  const [theme, setTheme] = useState<Theme>(() => savedTheme() ?? (system().matches ? 'dark' : 'light'))

  useEffect(() => show(theme), [theme])

  useEffect(() => {
    const media = system()
    const follow = () => {
      if (!savedTheme()) setTheme(media.matches ? 'dark' : 'light')
    }
    media.addEventListener('change', follow)
    return () => media.removeEventListener('change', follow)
  }, [])

  const toggle = useCallback(() => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // Storage can be blocked: the choice then lasts until the panel closes.
    }
    setTheme(next)
  }, [theme])

  return {theme, toggle}
}
