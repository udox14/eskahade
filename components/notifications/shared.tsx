'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle, Info, Warning, WarningCircle } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import type { InboxItem } from '@/lib/notifications/inbox'

export const NOTIF_CHANGED_EVENT = 'eskahade-notif-changed'
const POLL_MS = 60_000

/** Beri tahu bell/badge lain di halaman bahwa status baca berubah. */
export function announceNotificationsChanged(count?: number) {
  window.dispatchEvent(new CustomEvent(NOTIF_CHANGED_EVENT, { detail: { count } }))
}

/** Jumlah belum dibaca: polling saat tab terlihat + segarkan saat fokus/perubahan. */
export function useUnreadCount(audience: 'staff' | 'portal') {
  const [count, setCount] = useState(0)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/notifications/unread?audience=${audience}`, { cache: 'no-store', credentials: 'same-origin' })
      if (!res.ok) return
      const data = await res.json() as { count?: number }
      if (typeof data.count === 'number') setCount(data.count)
    } catch { /* jaringan putus: pertahankan angka terakhir */ }
  }, [audience])

  useEffect(() => {
    const first = window.setTimeout(refresh, 0)
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') refresh() }, POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    const onChanged = (event: Event) => {
      const next = (event as CustomEvent<{ count?: number }>).detail?.count
      if (typeof next === 'number') setCount(next); else refresh()
    }
    const onWorkerMessage = (event: MessageEvent) => { if (event.data?.type === 'eskahade-notification') refresh() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', refresh)
    window.addEventListener(NOTIF_CHANGED_EVENT, onChanged)
    navigator.serviceWorker?.addEventListener('message', onWorkerMessage)
    return () => {
      navigator.serviceWorker?.removeEventListener('message', onWorkerMessage)
      window.clearTimeout(first)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', refresh)
      window.removeEventListener(NOTIF_CHANGED_EVENT, onChanged)
    }
  }, [refresh])

  return { count, setCount, refresh }
}

const RTF = typeof Intl !== 'undefined' ? new Intl.RelativeTimeFormat('id', { numeric: 'auto' }) : null

export function formatRelativeTime(iso: string, now = Date.now()): string {
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return ''
  const diff = Math.round((time - now) / 1000)
  const abs = Math.abs(diff)
  if (abs < 60) return 'Baru saja'
  if (!RTF) return new Date(iso).toLocaleString('id-ID')
  if (abs < 3600) return RTF.format(Math.round(diff / 60), 'minute')
  if (abs < 86400) return RTF.format(Math.round(diff / 3600), 'hour')
  if (abs < 7 * 86400) return RTF.format(Math.round(diff / 86400), 'day')
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' })
}

/** Icon tile per level: soft tinted square with a matching glyph. */
const LEVEL_STYLE: Record<InboxItem['level'], { tile: string; Icon: typeof Info }> = {
  info: { tile: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300', Icon: Info },
  success: { tile: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300', Icon: CheckCircle },
  warning: { tile: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300', Icon: Warning },
  danger: { tile: 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300', Icon: WarningCircle },
}

export function UnreadBadge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null
  return (
    <span
      aria-hidden="true"
      className={cn(
        'absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white',
        className,
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}

export function NotificationRow({
  item,
  onOpen,
  compact = false,
}: {
  item: InboxItem
  onOpen: (item: InboxItem) => void
  compact?: boolean
}) {
  const unread = !item.read_at
  const { tile, Icon } = LEVEL_STYLE[item.level] ?? LEVEL_STYLE.info
  return (
    <button
      type="button"
      onClick={() => onOpen(item)}
      className={cn(
        'group flex w-full items-start gap-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-600',
        compact ? 'rounded-2xl px-3 py-3' : 'px-4 py-4 sm:px-5',
        unread
          ? 'bg-emerald-50/60 hover:bg-emerald-50 dark:bg-emerald-950/20 dark:hover:bg-emerald-950/40'
          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60',
      )}
    >
      <span className={cn('relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', tile)} aria-hidden="true">
        <Icon className="h-5 w-5" weight="duotone" />
        {unread && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-emerald-600 ring-2 ring-white dark:ring-slate-900" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className={cn('text-[14px] leading-snug text-slate-900 dark:text-slate-100', unread ? 'font-bold' : 'font-semibold')}>
            {item.title}
          </span>
          <span className="shrink-0 whitespace-nowrap text-[11.5px] text-slate-500">{formatRelativeTime(item.created_at)}</span>
        </span>
        <span className={cn('mt-1 block text-[13px] leading-relaxed text-slate-600 dark:text-slate-400', compact && 'line-clamp-3')}>
          {item.body}
        </span>
        {item.category_label && (
          <span className="mt-2 inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
            {item.category_label}
          </span>
        )}
      </span>
      {unread && <span className="sr-only">Belum dibaca</span>}
    </button>
  )
}
