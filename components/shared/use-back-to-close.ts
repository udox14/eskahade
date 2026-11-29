'use client'

import { useCallback, useEffect, useRef } from 'react'

/**
 * Let the phone's Back button (and the browser Back button) close an open
 * drawer/sheet instead of leaving the page.
 *
 * While `open`, a temporary history entry is pushed for the same URL. Back
 * pops it → `onClose()` runs. Closing any other way (✕, backdrop) removes the
 * entry again with `history.back()`.
 *
 * Next.js App Router keeps its own data in `history.state`; it is copied into
 * the temporary entry so the router never treats the pop as a foreign entry.
 *
 * If a link inside the overlay navigates, call the returned `beforeNavigate()`
 * first and navigate with `replace` so the new page takes the temporary
 * entry's place (no duplicate history entries).
 */
export function useBackToClose(open: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const navigatingRef = useRef(false)

  useEffect(() => {
    if (!open) return
    navigatingRef.current = false
    const marker = Math.random().toString(36).slice(2)
    window.history.pushState({ ...(window.history.state ?? {}), __eskOverlay: marker }, '', window.location.href)

    let poppedByBack = false
    const onPop = () => {
      if (window.history.state?.__eskOverlay === marker) return
      poppedByBack = true
      onCloseRef.current()
    }
    window.addEventListener('popstate', onPop)

    return () => {
      window.removeEventListener('popstate', onPop)
      // Closed by ✕/backdrop: drop the temporary entry. Not after Back (already
      // popped) and not when a link inside is navigating (it replaces it).
      if (!poppedByBack && !navigatingRef.current && window.history.state?.__eskOverlay === marker) {
        window.history.back()
      }
    }
  }, [open])

  return useCallback(() => { navigatingRef.current = true }, [])
}
