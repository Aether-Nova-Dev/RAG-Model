import createLogo from './logo'
import makeMovable from './movable'

// Named one by one so the bundler can fold each build down to a single
// branch. waterfox and librewolf are gecko, and used to fall to chromium.
const isFirefoxLike =
  import.meta.env.EXTENSION_PUBLIC_BROWSER === 'firefox' ||
  import.meta.env.EXTENSION_PUBLIC_BROWSER === 'waterfox' ||
  import.meta.env.EXTENSION_PUBLIC_BROWSER === 'librewolf' ||
  import.meta.env.EXTENSION_PUBLIC_BROWSER === 'gecko-based'

const PRODUCT_NAME = 'AetherLink'

export default function createContentApp(): HTMLDivElement {
  const container = document.createElement('div')
  container.className = 'content_script'

  // Firefox cannot open a sidebar from a message listener, so the gecko build
  // renders a hint naming the toolbar action instead of a dead control.
  const pill = document.createElement(isFirefoxLike ? 'div' : 'button')
  pill.className = isFirefoxLike
    ? 'content_pill content_pill_static'
    : 'content_pill'

  if (!isFirefoxLike) {
    ;(pill as HTMLButtonElement).type = 'button'
    pill.setAttribute('aria-label', `Open ${PRODUCT_NAME} sidebar`)
    pill.title = `Open ${PRODUCT_NAME}. Drag it up or down to move it.`
    makeMovable(container, pill, () => {
      // A page opened before the extension was reloaded holds a dead copy of this script:
      // the button removes itself instead of throwing "Extension context invalidated".
      if (!chrome.runtime?.id) {
        container.remove()
        return
      }
      chrome.runtime.sendMessage({type: 'openSidebar'}).catch(() => {})
    })
  }

  const text = document.createElement('span')
  text.className = 'content_pill_text'
  text.textContent = isFirefoxLike
    ? 'Use the toolbar icon to open the sidebar'
    : `Ask ${PRODUCT_NAME}`

  pill.appendChild(createLogo())
  pill.appendChild(text)
  container.appendChild(pill)

  return container
}
