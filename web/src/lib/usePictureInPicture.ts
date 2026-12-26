import { useCallback, useEffect, useRef, useState } from 'react'

type DocumentPictureInPictureApi = {
  requestWindow(options?: {
    width?: number
    height?: number
    disallowReturnToOpener?: boolean
    preferInitialWindowPlacement?: boolean
  }): Promise<Window>
  window: Window | null
}

declare global {
  interface Window {
    documentPictureInPicture?: DocumentPictureInPictureApi
  }
}

const PAGE_BACKGROUND = '#04130f'
const FONT_TIMEOUT_MS = 900
const STYLE_TIMEOUT_MS = 1500

function waitForStylesheet(target: Window, link: HTMLLinkElement): Promise<void> {
  return new Promise((resolve) => {
    const timer = target.setTimeout(resolve, STYLE_TIMEOUT_MS)
    const done = () => {
      target.clearTimeout(timer)
      resolve()
    }
    link.addEventListener('load', done, { once: true })
    link.addEventListener('error', done, { once: true })
  })
}

// Fetching the CSS text and inlining it avoids both the CORS/link pitfalls of a
// copied <link> and the flash of unstyled content while the PiP window loads.
async function appendStylesheet(target: Window, href: string): Promise<void> {
  try {
    const response = await fetch(href, { credentials: 'same-origin' })
    if (response.ok) {
      const style = target.document.createElement('style')
      style.textContent = await response.text()
      target.document.head.appendChild(style)
      return
    }
  } catch {
    // Cross-origin stylesheets (e.g. Google Fonts) fall back to a linked sheet.
  }
  const link = target.document.createElement('link')
  link.rel = 'stylesheet'
  link.href = href
  const loaded = waitForStylesheet(target, link)
  target.document.head.appendChild(link)
  await loaded
}

async function copyStyles(target: Window): Promise<void> {
  const head = target.document.head
  const sources = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
  await Promise.all(
    sources.map(async (node) => {
      if (node.tagName === 'STYLE') {
        const style = target.document.createElement('style')
        style.textContent = node.textContent ?? ''
        head.appendChild(style)
        return
      }
      const href = (node as HTMLLinkElement).href
      if (href) await appendStylesheet(target, href)
    }),
  )
}

async function waitForFonts(target: Window): Promise<void> {
  try {
    const loads = ['600 14px Manrope', '700 16px "Barlow Condensed"', '800 28px "Barlow Condensed"'].map((font) =>
      target.document.fonts.load(font).catch(() => undefined),
    )
    await Promise.race([
      Promise.all(loads),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, FONT_TIMEOUT_MS)
      }),
    ])
  } catch {
    // Web fonts are best-effort; the styled fallbacks render immediately.
  }
}

export type PictureInPictureController = {
  supported: boolean
  active: boolean
  container: HTMLElement | null
  open: () => Promise<boolean>
  close: () => void
}

export function usePictureInPicture(): PictureInPictureController {
  const supported = typeof window !== 'undefined' && 'documentPictureInPicture' in window
  const [active, setActive] = useState(false)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const windowRef = useRef<Window | null>(null)
  const openingRef = useRef(false)
  // Bumped on every close so an in-flight requestWindow() that resolves after
  // the fan already came back to the tab is dropped instead of staying afloat.
  const sessionRef = useRef(0)

  const close = useCallback(() => {
    sessionRef.current += 1
    const win = windowRef.current
    windowRef.current = null
    setContainer(null)
    setActive(false)
    if (win) {
      try {
        win.close()
      } catch {
        // Already closed.
      }
    }
  }, [])

  const open = useCallback(async (): Promise<boolean> => {
    const api = window.documentPictureInPicture
    if (!api) return false
    if (windowRef.current && !windowRef.current.closed) {
      windowRef.current.focus()
      return true
    }
    if (openingRef.current) return false
    openingRef.current = true
    const session = ++sessionRef.current
    try {
      const pipWindow = await api.requestWindow({ width: 360, height: 320 })
      if (sessionRef.current !== session) {
        try {
          pipWindow.close()
        } catch {
          // Already closed.
        }
        return false
      }
      const doc = pipWindow.document
      doc.documentElement.lang = 'en'
      doc.documentElement.className = 'bg-background'
      doc.documentElement.style.backgroundColor = PAGE_BACKGROUND
      doc.title = 'Krikbuzz live score'
      doc.body.className = 'bg-background text-foreground antialiased'
      doc.body.style.margin = '0'
      doc.body.style.overflow = 'hidden'
      doc.body.style.backgroundColor = PAGE_BACKGROUND
      const root = doc.createElement('div')
      root.id = 'krikbuzz-pip-root'
      root.style.height = '100dvh'
      root.style.width = '100%'
      doc.body.appendChild(root)

      windowRef.current = pipWindow
      pipWindow.addEventListener('pagehide', () => {
        if (windowRef.current === pipWindow) {
          windowRef.current = null
          setContainer(null)
          setActive(false)
        }
      })

      await copyStyles(pipWindow)
      await waitForFonts(pipWindow)
      if (sessionRef.current !== session || windowRef.current !== pipWindow || pipWindow.closed) {
        try {
          pipWindow.close()
        } catch {
          // Already closed.
        }
        return false
      }

      setContainer(root)
      setActive(true)
      return true
    } catch {
      windowRef.current = null
      setContainer(null)
      setActive(false)
      return false
    } finally {
      openingRef.current = false
    }
  }, [])

  useEffect(
    () => () => {
      sessionRef.current += 1
      const win = windowRef.current
      windowRef.current = null
      if (win) {
        try {
          win.close()
        } catch {
          // Ignore.
        }
      }
    },
    [],
  )

  return { supported, active, container, open, close }
}
