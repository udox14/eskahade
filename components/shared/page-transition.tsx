'use client'

import { useLayoutEffect } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'

/**
 * Animated route changes via the browser View Transitions API.
 * The old page is captured, we navigate, and the transition completes
 * once the new route has committed (signalled by <PageTransitionReady />,
 * mounted once in the root layout). Unsupported browsers and
 * reduced-motion users get a plain navigation.
 *
 * `waitFor` (a CSS selector) holds the transition until that element exists,
 * so slow pages (e.g. the dashboard behind its loading skeleton) morph into
 * their real content instead of the skeleton.
 */

type Pending = { resolve: () => void; waitFor?: string }
let pending: Pending | null = null

type StartViewTransition = (cb: () => Promise<void>) => unknown
type TransitionOptions = { waitFor?: string; timeout?: number }

export function runPageTransition(navigate: () => void, opts: TransitionOptions = {}) {
  const start = (document as Document & { startViewTransition?: StartViewTransition }).startViewTransition
  if (!start || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    navigate()
    return
  }
  start.call(
    document,
    () =>
      new Promise<void>((resolve) => {
        const entry: Pending = {
          waitFor: opts.waitFor,
          resolve: () => {
            if (pending === entry) pending = null
            resolve()
          },
        }
        pending = entry
        navigate()
        // Never freeze the screen for long if the route is slow to commit.
        window.setTimeout(entry.resolve, opts.timeout ?? (opts.waitFor ? 4000 : 2500))
      }),
  )
}

/** Resolves a pending page transition when the route (and `waitFor` element) is ready. */
export function PageTransitionReady() {
  const pathname = usePathname()
  useLayoutEffect(() => {
    const current = pending
    if (!current) return
    if (!current.waitFor || document.querySelector(current.waitFor)) {
      current.resolve()
      return
    }
    const observer = new MutationObserver(() => {
      if (document.querySelector(current.waitFor!)) {
        observer.disconnect()
        // Let the new content paint once before the snapshot is taken.
        requestAnimationFrame(() => current.resolve())
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
    return () => observer.disconnect()
  }, [pathname])
  return null
}

type NavOptions = { replace?: boolean; refresh?: boolean; waitFor?: string }

export function usePageTransition() {
  const router = useRouter()
  return (href: string, opts: NavOptions = {}) =>
    runPageTransition(() => {
      if (opts.replace) router.replace(href)
      else router.push(href)
      if (opts.refresh) router.refresh()
    }, { waitFor: opts.waitFor })
}

/** next/link that animates with a page transition on plain clicks. */
export function TransitionLink({
  href,
  replace,
  onClick,
  waitFor,
  ...props
}: React.ComponentProps<typeof Link> & { href: string; waitFor?: string }) {
  const go = usePageTransition()
  return (
    <Link
      href={href}
      replace={replace}
      {...props}
      onClick={(e) => {
        onClick?.(e)
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        go(href, { replace: Boolean(replace), waitFor })
      }}
    />
  )
}
