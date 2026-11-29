import React from 'react'
import { requirePortalSession } from '@/lib/portal/session'
import { BottomNav } from '../_components/bottom-nav'

export const dynamic = 'force-dynamic'

export default async function PortalAppLayout({ children }: { children: React.ReactNode }) {
  await requirePortalSession()

  return (
    <div className="mx-auto min-h-dvh w-full max-w-md pb-24 pt-[var(--sat)]">
      {/* Status bar strip: content scrolls under the phone status bar without colliding. */}
      <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[45] h-[var(--sat)] bg-white/85 backdrop-blur-xl dark:bg-slate-950/85" />
      {children}
      <BottomNav />
    </div>
  )
}
