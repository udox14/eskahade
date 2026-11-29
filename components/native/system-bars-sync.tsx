'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

/**
 * Keeps the phone status bar readable while the app draws edge-to-edge.
 * Pages whose top is a dark photo (landing, login, dashboard home) get light
 * status-bar icons; all other pages are white at the top and get dark icons.
 *
 * - APK (Capacitor 8): SystemBars.setStyle — DARK = light icons on dark content.
 * - Browser / PWA: <meta name="theme-color"> tints the browser/PWA status bar.
 */
const DARK_TOP = new Set(['/', '/login', '/portal-ortu/login', '/dashboard'])
const DARK_COLOR = '#0b1f18'
const LIGHT_COLOR = '#ffffff'

function isNativeApp() {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor
  return /ESKAHADE_APP_NATIVE/i.test(navigator.userAgent) && cap?.isNativePlatform?.() === true
}

export function SystemBarsSync() {
  const pathname = usePathname()

  useEffect(() => {
    const darkTop = DARK_TOP.has(pathname ?? '')

    // Browser / installed PWA
    const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    metas.forEach(meta => meta.setAttribute('content', darkTop ? DARK_COLOR : LIGHT_COLOR))

    // APK
    if (!isNativeApp()) return
    let cancelled = false
    import('@capacitor/core')
      .then(({ SystemBars, SystemBarsStyle, SystemBarType }) => {
        if (cancelled) return
        return SystemBars.setStyle({
          style: darkTop ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
          bar: SystemBarType.StatusBar,
        })
      })
      .catch(() => { /* older APK without SystemBars: keep default */ })
    return () => { cancelled = true }
  }, [pathname])

  return null
}
