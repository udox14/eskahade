'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { House, Search, X } from 'lucide-react'
import type { FiturAkses } from '@/lib/cache/fitur-akses'
import {
  getActiveMenu,
  getIcon,
  getMenuTitle,
  GROUP_ORDER,
  sortFiturItems,
} from '@/lib/menu/config'
import type { SidebarGroupConfig } from '@/lib/menu/groups'
import { useBackToClose } from '@/components/shared/use-back-to-close'

type Props = {
  open: boolean
  items: FiturAkses[]
  groups: SidebarGroupConfig[]
  onClose: () => void
}

export function MobileMenuSheet({ open, items, groups, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const navRef = useRef<HTMLElement>(null)

  const [search, setSearch] = useState('')
  const [isClosing, setIsClosing] = useState(false)
  const closeTimerRef = useRef<number | null>(null)
  const pathname = usePathname()
  const closeImmediately = () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = null
    setIsClosing(false)
    setSearch('')
    dialogRef.current?.close()
    onClose()
  }
  const closeMenu = () => {
    setSearch('')
    if (closeTimerRef.current !== null) return
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180
    setIsClosing(delay > 0)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setIsClosing(false)
      onClose()
    }, delay)
  }

  // Tombol Back HP / peramban menutup sheet, bukan pindah halaman.
  const beforeNavigate = useBackToClose(open, closeMenu)
  const navigateFromSheet = () => { beforeNavigate(); closeImmediately() }

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) {
      dialog.showModal()
    } else if (!open && dialog.open) {
      dialog.close()
    }
  }, [open])

  useEffect(() => {
    if (!open || search) return
    const frame = window.requestAnimationFrame(() => {
      const nav = navRef.current
      const activeItem = nav?.querySelector<HTMLElement>('[aria-current="page"]')
      if (nav && activeItem) {
        nav.scrollTop += activeItem.getBoundingClientRect().top - nav.getBoundingClientRect().top
          - nav.clientHeight / 2 + activeItem.clientHeight / 2
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open, pathname, search])

  useEffect(() => {
    if (open) closeImmediately()
    // Route changes can also come from browser history while the dialog is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  useEffect(() => () => {
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
  }, [])

  const groupedItems = useMemo(() => {
    const available = items.filter(item => item.is_active && item.href !== '/dashboard')
    const map = new Map<string, FiturAkses[]>()
    for (const item of available) {
      const bucket = map.get(item.group_name) ?? []
      bucket.push(item)
      map.set(item.group_name, bucket)
    }

    const configured = new Set(groups.map(group => group.group_name))
    const configuredOrder = [...groups]
      .filter(group => map.has(group.group_name))
      .sort((a, b) => a.urutan - b.urutan || a.group_name.localeCompare(b.group_name))
      .map(group => group.group_name)
    const fallbackOrder = GROUP_ORDER.filter(group => map.has(group) && !configured.has(group))
    const fallbackSet = new Set(fallbackOrder)
    const leftovers = [...map.keys()]
      .filter(group => !configured.has(group) && !fallbackSet.has(group))
      .sort((a, b) => {
        const minPosition = (name: string) => Math.min(...(map.get(name) ?? []).map(item => item.urutan))
        return minPosition(a) - minPosition(b) || a.localeCompare(b)
      })

    const groupLabels = new Map(groups.map(group => [group.group_name, group.label || group.group_name]))
    const needle = search.trim().toLocaleLowerCase('id')
    return [...configuredOrder, ...fallbackOrder, ...leftovers]
      .map(group => {
        const label = groupLabels.get(group) || group
        const groupItems = sortFiturItems(map.get(group) ?? [])
        const filtered = needle
          ? groupItems.filter(item =>
              getMenuTitle(item.title).toLocaleLowerCase('id').includes(needle) ||
              item.title.toLocaleLowerCase('id').includes(needle) ||
              label.toLocaleLowerCase('id').includes(needle) ||
              group.toLocaleLowerCase('id').includes(needle)
            )
          : groupItems
        return { group, label, items: filtered }
      })
      .filter(entry => entry.items.length > 0)
  }, [groups, items, search])

  const activeHref = getActiveMenu(pathname, items)

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="mobile-menu-title"
      aria-modal="true"
      onCancel={event => { event.preventDefault(); closeMenu() }}
      onClick={event => { if (event.target === event.currentTarget) closeMenu() }}
      style={{ fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }}
      className="mobile-menu-dialog fixed inset-0 m-0 h-screen w-screen max-h-none max-w-none overflow-visible border-0 bg-transparent p-0 text-[#14211b] backdrop:bg-black/45 backdrop:backdrop-blur-sm"
    >
      <section className={"mobile-menu-panel absolute inset-x-0 bottom-0 flex h-[84dvh] max-h-[900px] flex-col overflow-hidden rounded-t-[28px] bg-white shadow-[0_-12px_40px_rgba(14,42,32,.18)] " + (isClosing ? 'mobile-menu-panel-closing' : '')}>
        <div className="shrink-0 px-5 pb-3 pt-3 sm:px-6">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[#d5dbd8]" aria-hidden="true" />
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 id="mobile-menu-title" className="text-[20px] font-extrabold tracking-[-0.01em] text-[#0e2a20]">Menu</h2>
            <div className="flex items-center gap-2">
              <Link
                href="/dashboard"
                onClick={navigateFromSheet}
                replace
                aria-current={pathname === '/dashboard' ? 'page' : undefined}
                className={'flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition duration-200 active:scale-95 motion-reduce:transition-none ' +
                  (pathname === '/dashboard' ? 'bg-[var(--accent-solid)] text-white' : 'bg-[#f3f6f4] text-[#0e2a20] hover:bg-[#e8eeea]')}
              >
                <House className="h-4 w-4" aria-hidden="true" />
                Home
              </Link>
              <button type="button" onClick={closeMenu} aria-label="Tutup menu" className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f6f4] text-[#0e2a20] transition duration-200 hover:bg-[#e8eeea] active:scale-95 motion-reduce:transition-none">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>
          <label className="mobile-menu-search flex h-11 items-center gap-2.5 rounded-xl border border-[#e3e7e5] bg-[#f5f7f6] px-3.5 transition focus-within:border-[#0e2a20] focus-within:bg-white focus-within:ring-4 focus-within:ring-[#0e2a20]/10">
            <Search className="h-4 w-4 shrink-0 text-[#6b7670]" aria-hidden="true" />
            <input
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Cari menu"
              aria-label="Cari menu"
              className="min-w-0 flex-1 bg-transparent text-[14px] outline-none placeholder:text-[#a3aca7]"
            />
            {search && <button type="button" onClick={() => setSearch('')} aria-label="Hapus pencarian" className="rounded-full p-1 text-[#6b7670] hover:bg-[#e8eeea]"><X className="h-4 w-4" /></button>}
          </label>
        </div>

        <nav ref={navRef} aria-label="Semua menu" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 pt-1 sm:px-6">
          {groupedItems.length === 0 ? (
            <p className="px-2 py-8 text-center text-[13px] text-[#6b7670]">Menu tidak ditemukan.</p>
          ) : groupedItems.map(({ group, label, items: groupItems }) => {
            return (
              <section key={group} aria-labelledby={'menu-group-' + group.replace(/[^a-zA-Z0-9_-]/g, '-') } className="mb-6 last:mb-2">
                {group !== '_standalone' && (
                  <h3 id={'menu-group-' + group.replace(/[^a-zA-Z0-9_-]/g, '-') } className="mb-3 text-[13px] font-bold text-[#0e2a20]">
                    {label}
                  </h3>
                )}
                <div className="grid grid-cols-4 gap-x-3 gap-y-4 sm:grid-cols-6">
                  {groupItems.map(item => {
                    const Icon = getIcon(item.icon)
                    const active = activeHref === item.href
                    const title = getMenuTitle(item.title)
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={navigateFromSheet}
                replace
                        aria-label={title}
                        aria-current={active ? 'page' : undefined}
                        className="group flex min-w-0 flex-col items-center gap-1.5 rounded-2xl text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0e2a20]"
                      >
                        <span className={'flex h-16 w-full items-center justify-center rounded-[20px] transition duration-200 group-active:scale-95 motion-reduce:transform-none ' +
                          (active ? 'bg-[var(--accent-solid)] text-white' : 'bg-[var(--accent-soft)] text-[var(--accent-ink)] group-hover:bg-[var(--accent-soft-hover)]')}>
                          <Icon className="h-6 w-6" aria-hidden="true" />
                        </span>
                        <span className={'line-clamp-2 w-full px-0.5 text-[11.5px] leading-tight break-words ' + (active ? 'font-bold text-[#0e2a20]' : 'font-medium text-[#14211b]')}>{title}</span>
                      </Link>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </nav>
        <div className="shrink-0 pb-[var(--sab)]" />
      </section>
    </dialog>
  )
}
