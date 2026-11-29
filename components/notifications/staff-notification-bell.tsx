'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bell, BellSlash, CircleNotch, X } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import type { InboxItem } from '@/lib/notifications/inbox'
import { getMyNotifications, markAllMyNotificationsRead, markMyNotificationsRead } from '@/app/dashboard/notifikasi/actions'
import { announceNotificationsChanged, NotificationRow, UnreadBadge, useUnreadCount } from './shared'
import { useBackToClose } from '@/components/shared/use-back-to-close'

const FONT = { fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }

/** WIB calendar day key, for "Hari ini / Kemarin / Sebelumnya" grouping. */
function wibDay(iso: string | number) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(iso))
}

function groupByDay(items: InboxItem[]) {
  const today = wibDay(Date.now())
  const yesterday = wibDay(Date.now() - 86_400_000)
  const groups: { label: string; items: InboxItem[] }[] = []
  for (const item of items) {
    const day = wibDay(item.created_at)
    const label = day === today ? 'Hari ini' : day === yesterday ? 'Kemarin' : 'Sebelumnya'
    const last = groups[groups.length - 1]
    if (last?.label === label) last.items.push(item)
    else groups.push({ label, items: [item] })
  }
  return groups
}

/**
 * Bell notifikasi pegawai dengan 8 notifikasi terbaru.
 * Panel dirender lewat portal ke <body> agar tidak terpotong oleh area
 * yang ber-overflow (mis. hero dashboard): bottom sheet di HP, popover di desktop.
 */
export function StaffNotificationBell({ tone = 'light' }: { tone?: 'light' | 'overlay' }) {
  const router = useRouter()
  const { count, setCount } = useUnreadCount('staff')
  const [open, setOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const [items, setItems] = useState<InboxItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // Tombol Back HP / peramban menutup panel, bukan pindah halaman.
  const beforeNavigate = useBackToClose(open && !closing, () => close())

  // Position the desktop popover under the bell (fixed, so no parent can clip it).
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (rect) setAnchor({ top: rect.bottom + 10, right: Math.max(12, window.innerWidth - rect.right) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (panelRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      close()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  async function load() {
    setError(null)
    const res = await getMyNotifications({ limit: 8 })
    if (!res.ok) { setError(res.error); setItems([]); return }
    setItems(res.data.items)
    setCount(res.data.unread)
  }

  function close() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setOpen(false); return }
    setClosing(true)
    window.setTimeout(() => { setOpen(false); setClosing(false) }, 220)
  }

  function toggle() {
    if (open) { close(); return }
    setOpen(true)
    setItems(null)
    void load()
  }

  async function openItem(item: InboxItem) {
    beforeNavigate()
    setOpen(false)
    if (!item.read_at) {
      const res = await markMyNotificationsRead([item.id])
      if (res.ok) { setCount(res.data); announceNotificationsChanged(res.data) }
    }
    router.replace(item.link || '/dashboard/notifikasi')
  }

  async function readAll() {
    const res = await markAllMyNotificationsRead()
    if (!res.ok) return
    setCount(0)
    announceNotificationsChanged(0)
    setItems(prev => prev?.map(i => ({ ...i, read_at: i.read_at ?? new Date().toISOString() })) ?? prev)
  }

  const panel = (
    <div style={FONT} className="text-[#14211b]">
      {/* Backdrop (mobile) */}
      <div
        aria-hidden="true"
        onClick={close}
        className={cn('fixed inset-0 z-[90] bg-black/40 backdrop-blur-[2px] md:hidden', closing ? 'notif-fade-out' : 'notif-fade-in')}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Notifikasi"
        style={anchor ? ({ '--notif-top': `${anchor.top}px`, '--notif-right': `${anchor.right}px` } as React.CSSProperties) : undefined}
        className={cn(
          'fixed z-[100] flex flex-col overflow-hidden bg-white',
          // mobile: bottom sheet
          'inset-x-0 bottom-0 max-h-[82dvh] rounded-t-[28px] pb-[var(--sab)] shadow-[0_-12px_40px_rgba(14,42,32,0.18)]',
          closing ? 'notif-sheet-out' : 'notif-sheet-in',
          // desktop: popover under the bell
          'md:inset-x-auto md:bottom-auto md:top-[var(--notif-top)] md:right-[var(--notif-right)] md:w-[400px] md:max-h-[min(560px,calc(100dvh-6rem))] md:rounded-3xl md:pb-0 md:shadow-2xl md:shadow-[#0e2a20]/15 md:ring-1 md:ring-[#eef0ee]',
        )}
      >
        {/* Header */}
        <div className="shrink-0 px-5 pb-3 pt-3 md:pt-5">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#d5dbd8] md:hidden" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-[20px] font-extrabold tracking-[-0.01em] text-[#0e2a20]">Notifikasi</h2>
              {count > 0 && (
                <span className="rounded-full bg-[#0e2a20] px-2 py-0.5 text-[11px] font-bold text-white">{count > 99 ? '99+' : count} baru</span>
              )}
            </div>
            <button
              type="button"
              onClick={close}
              aria-label="Tutup notifikasi"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f6f4] text-[#0e2a20] transition hover:bg-[#e8eeea] active:scale-95"
            >
              <X className="h-4 w-4" weight="bold" />
            </button>
          </div>
          {count > 0 && (
            <button type="button" onClick={readAll} className="mt-1 text-[12.5px] font-semibold text-[#247451] hover:text-[#0e2a20]">
              Tandai semua sudah dibaca
            </button>
          )}
        </div>

        {/* List */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-2">
          {items === null && (
            <div className="flex items-center justify-center gap-2 px-4 py-12 text-[13px] text-[#6b7670]">
              <CircleNotch className="h-4 w-4 animate-spin" aria-hidden="true" /> Memuat notifikasi…
            </div>
          )}
          {items !== null && error && <p className="px-4 py-10 text-center text-[13px] text-rose-600">{error}</p>}
          {items !== null && !error && items.length === 0 && (
            <div className="flex flex-col items-center px-6 py-12 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f3f6f4] text-[#6b7670]">
                <BellSlash className="h-6 w-6" aria-hidden="true" />
              </span>
              <p className="mt-3 text-[14px] font-semibold text-[#0e2a20]">Belum ada notifikasi</p>
              <p className="mt-0.5 text-[12.5px] text-[#6b7670]">Pemberitahuan baru akan muncul di sini.</p>
            </div>
          )}
          {items && !error && groupByDay(items).map(group => (
            <section key={group.label} className="mb-1">
              <h3 className="px-3 pb-1.5 pt-3 text-[12px] font-bold uppercase tracking-[0.06em] text-[#6b7670]">{group.label}</h3>
              <div className="space-y-1">
                {group.items.map(item => <NotificationRow key={item.id} item={item} onOpen={openItem} compact />)}
              </div>
            </section>
          ))}
        </div>

        {/* Footer */}
        <div className="shrink-0 border-t border-[#eef0ee] p-3">
          <Link
            href="/dashboard/notifikasi"
            onClick={() => { beforeNavigate(); setOpen(false) }}
            replace
            className="flex h-11 items-center justify-center rounded-full bg-[#f3f6f4] text-[13.5px] font-bold text-[#0e2a20] transition hover:bg-[#e8eeea]"
          >
            Lihat semua notifikasi
          </Link>
        </div>
      </div>
    </div>
  )

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={count > 0 ? `Notifikasi, ${count} belum dibaca` : 'Notifikasi'}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Notifikasi"
        className={cn(
          'relative flex h-9 w-9 items-center justify-center rounded-full transition active:scale-95 motion-reduce:transition-none',
          tone === 'overlay'
            ? 'border border-current/30 backdrop-blur-md hover:bg-white/15'
            : open ? 'bg-[#e8eeea] text-[#0e2a20]' : 'bg-[#f3f6f4] text-[#0e2a20] hover:bg-[#e8eeea]',
        )}
      >
        <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        <UnreadBadge count={count} />
      </button>

      {open && typeof document !== 'undefined' && createPortal(panel, document.body)}
    </div>
  )
}
