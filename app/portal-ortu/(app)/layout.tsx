import React from 'react'
import { requirePortalSession } from '@/lib/portal/session'
import { BottomNav, PortalSidebar } from '../_components/bottom-nav'

export const dynamic = 'force-dynamic'

export default async function PortalAppLayout({ children }: { children: React.ReactNode }) {
  await requirePortalSession()

  return (
    <div className="mx-auto min-h-dvh w-full max-w-md pb-24 pt-[var(--sat)] lg:max-w-none lg:pb-0 lg:pt-0 lg:pl-64">
      {/* Status bar strip: content scrolls under the phone status bar without colliding. */}
      <div aria-hidden className="lg:hidden pointer-events-none fixed inset-x-0 top-0 z-[45] h-[var(--sat)] bg-white/85 backdrop-blur-xl dark:bg-slate-950/85" />
      <div className="lg:mx-auto lg:max-w-5xl">{children}</div>
      <BottomNav />
      <PortalSidebar />
    </div>
  )
}
