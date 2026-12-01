'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Bell, CalendarCheck, ClockCounterClockwise, CreditCard, House, User } from '@phosphor-icons/react'

const TABS = [
  { href: '/portal-ortu/beranda', label: 'Beranda', icon: House, matchPaths: ['/portal-ortu/beranda'] },
  { href: '/portal-ortu/tagihan', label: 'Tagihan', icon: CreditCard, matchPaths: ['/portal-ortu/tagihan'] },
  { href: '/portal-ortu/aktivitas', label: 'Aktivitas', icon: CalendarCheck, matchPaths: ['/portal-ortu/aktivitas', '/portal-ortu/absensi', '/portal-ortu/pelanggaran'] },
  { href: '/portal-ortu/riwayat', label: 'Riwayat', icon: ClockCounterClockwise, matchPaths: ['/portal-ortu/riwayat'] },
  { href: '/portal-ortu/akun', label: 'Akun', icon: User, matchPaths: ['/portal-ortu/akun'] },
]

function tabIndexForPath(pathname: string) {
  return TABS.findIndex(tab => tab.matchPaths.some(p => pathname === p || pathname.startsWith(p + '/')))
}

export function BottomNav() {
  const pathname = usePathname()
  // Optimistic: sorotan langsung pindah saat disentuh, tanpa menunggu halaman selesai dimuat.
  const [tappedIndex, setTappedIndex] = useState<number | null>(null)

  useEffect(() => {
    setTappedIndex(null)
  }, [pathname])

  const routeIndex = tabIndexForPath(pathname)
  const activeIndex = tappedIndex ?? routeIndex

  return (
    <nav className="lg:hidden fixed bottom-0 left-1/2 -translate-x-1/2 z-40 w-full max-w-md bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/70 dark:border-slate-800 shadow-[0_-4px_20px_rgba(0,0,0,0.04)] pb-[max(var(--sab),0.5rem)] pt-1">
      <div className="relative grid grid-cols-5 px-1.5">
        {/* Pil sorotan tunggal yang meluncur antar tab */}
        {activeIndex >= 0 && (
          <span
            aria-hidden
            className="pointer-events-none absolute top-0 bottom-0 left-1.5 flex w-[calc((100%-0.75rem)/5)] items-start justify-center transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none will-change-transform"
            style={{ transform: `translateX(${activeIndex * 100}%)` }}
          >
            <span className="mt-1 h-8 w-14 rounded-full bg-emerald-100/90 dark:bg-emerald-950/70" />
          </span>
        )}

        {TABS.map((tab, index) => {
          const active = index === activeIndex
          const Icon = tab.icon
          return (
            <Link
              key={tab.href}
              href={tab.href}
              prefetch={true}
              onClick={e => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
                setTappedIndex(index)
              }}
              aria-current={index === routeIndex ? 'page' : undefined}
              className={`relative z-10 flex min-h-[54px] flex-col items-center justify-center gap-1 py-1 transition-[transform,color] duration-200 active:scale-[0.94] motion-reduce:transition-none ${
                active
                  ? 'text-emerald-900 dark:text-emerald-300'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <span className="flex h-8 w-14 items-center justify-center">
                <Icon
                  className={`h-[22px] w-[22px] transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none ${
                    active ? 'scale-110' : 'scale-100'
                  }`}
                  weight={active ? 'fill' : 'regular'}
                />
              </span>
              <span
                className={`text-[10.5px] tracking-tight leading-none transition-colors duration-200 ${
                  active ? 'font-bold' : 'font-medium'
                }`}
              >
                {tab.label}
              </span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}

/** Navigasi samping untuk layar lebar (desktop). Di HP tidak tampil sama sekali. */
export function PortalSidebar() {
  const pathname = usePathname()
  const items = [...TABS, { href: '/portal-ortu/notifikasi', label: 'Notifikasi', icon: Bell, matchPaths: ['/portal-ortu/notifikasi'] }]

  return (
    <aside
      aria-label="Navigasi portal"
      className="hidden lg:flex fixed inset-y-0 left-0 z-40 w-64 flex-col border-r border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-6"
    >
      <div className="px-3 pb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Portal Wali Santri</p>
        <p className="mt-1 text-lg font-black tracking-tight text-slate-950 dark:text-slate-100">ESKAHADE</p>
      </div>
      <nav className="flex flex-col gap-1">
        {items.map(tab => {
          const active = tab.matchPaths.some(p => pathname === p || pathname.startsWith(p + '/'))
          const Icon = tab.icon
          return (
            <Link
              key={tab.href}
              href={tab.href}
              prefetch={true}
              aria-current={active ? 'page' : undefined}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-[background-color,color,transform] duration-200 active:scale-[0.98] motion-reduce:transition-none ${
                active
                  ? 'bg-emerald-100/90 dark:bg-emerald-950/70 font-bold text-emerald-900 dark:text-emerald-300'
                  : 'font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="h-5 w-5 shrink-0" weight={active ? 'fill' : 'regular'} />
              {tab.label}
            </Link>
          )
        })}
      </nav>
    </aside>
  )
}
