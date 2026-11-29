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
 */

let pendingResolve: (() => void) | null = null

type StartViewTransition = (cb: () => Promise<void>) => unknown

export function runPageTransition(navigate: () => void) {
  const start = (document as Document & { startViewTransition?: StartViewTransition }).startViewTransition
  if (!start || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    navigate()
    return
  }
  start.call(
    document,
    () =>
      new Promise<void>((resolve) => {
        const done = () => {
          if (pendingResolve === done) pendingResolve = null
          resolve()
        }
        pendingResolve = done
        navigate()
        // Never freeze the screen for long if the route is slow to commit.
        window.setTimeout(done, 2500)
      }),
  )
}

/** Resolves a pending page transition when the route has changed. */
export function PageTransitionReady() {
  const pathname = usePathname()
  useLayoutEffect(() => {
    pendingResolve?.()
  }, [pathname])
  return null
}

type NavOptions = { replace?: boolean; refresh?: boolean }

export function usePageTransition() {
  const router = useRouter()
  return (href: string, opts: NavOptions = {}) =>
    runPageTransition(() => {
      if (opts.replace) router.replace(href)
      else router.push(href)
      if (opts.refresh) router.refresh()
    })
}

/** next/link that animates with a page transition on plain clicks. */
export function TransitionLink({
  href,
  replace,
  onClick,
  ...props
}: React.ComponentProps<typeof Link> & { href: string }) {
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
        go(href, { replace: Boolean(replace) })
      }}
    />
  )
}
