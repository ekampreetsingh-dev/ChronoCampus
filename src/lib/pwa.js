import { useCallback, useEffect, useState } from 'react'

/**
 * Installing the app.
 *
 * Chromium browsers offer an install from three places — the address bar, the
 * three-dot menu, and a right-click on the page — and Android offers one from
 * the browser menu. None of those need this file: they appear because the app
 * ships a manifest and a service worker. What this file adds is the fourth
 * place, the one the app controls: a menu item of its own, so a reader who has
 * never met `beforeinstallprompt` can still put ChronoCampus on their dock.
 *
 * `beforeinstallprompt` fires once, early, and only if the browser has decided
 * the app qualifies. Catching it is what suppresses the browser's own timing in
 * favour of ours; if it never fires — Safari, Firefox, a browser that already
 * prompted — the menu item simply is not there, and on iOS the honest answer is
 * the Share sheet, which the hook reports as a hint instead of a button that
 * cannot work.
 */
export function useInstallPrompt() {
  const [deferred, setDeferred] = useState(null)
  const [installed, setInstalled] = useState(() => {
    if (typeof window === 'undefined') return false
    const standalone = window.matchMedia?.('(display-mode: standalone)')?.matches
    return Boolean(standalone || window.navigator.standalone)
  })

  useEffect(() => {
    const onPrompt = (event) => {
      /* The browser's own prompt is deferred, not prevented: holding the event
         is the only way to answer it from our own control later. */
      event.preventDefault()
      setDeferred(event)
    }
    const onInstalled = () => {
      setDeferred(null)
      setInstalled(true)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const install = useCallback(async () => {
    if (!deferred) return 'unavailable'
    deferred.prompt()
    const choice = await deferred.userChoice
    setDeferred(null)
    return choice?.outcome || 'dismissed'
  }, [deferred])

  /* iOS has no install event at all. The gesture is Share → Add to Home Screen,
     so the app says that rather than offering a button that does nothing. */
  const ios =
    typeof navigator !== 'undefined' &&
    /iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '')

  return { canInstall: Boolean(deferred), installed, install, iosHint: ios && !installed }
}

/**
 * Register the worker that makes the install possible.
 *
 * Called once, on load, from `main.jsx`. It is registered in development as well
 * as in production so the install prompt is testable in a preview, and the
 * worker itself is network-first for navigations, so a registered worker can
 * never hand a developer a stale page: the network always wins when there is
 * one, and the cache is only the fallback.
 */
export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  const register = () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* An install that cannot register is not an error the reader can act on.
         The app is a web app either way. */
    })
  }
  const onLoad = () => {
    window.removeEventListener('load', onLoad)
    register()
  }
  /* The entry point calls this while the document is still parsing, so the
     registration waits for load — and takes its own listener back off the window
     when that fires, rather than leaving a handler for the life of the page. */
  if (typeof document !== 'undefined' && document.readyState === 'complete') register()
  else window.addEventListener('load', onLoad)
}
