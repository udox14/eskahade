'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import type { FiturAkses } from '@/lib/cache/fitur-akses'
import { List as MenuList } from '@phosphor-icons/react'
import { getIcon, getMenuTitle } from '@/lib/menu/config'

interface BottomNavProps {
  fiturAkses: FiturAkses[]
  globalEnabled: boolean
  userShowBottomNav: boolean
  onOpenMenu: () => void
  menuOpen: boolean
}

/** Slot order in the bar: two items, the Menu button in the middle, two items. */
const MENU_SLOT = 2

/**
 * Bottom navigation bar (mobile only), attached to the bottom edge.
 * A soft green pill behind the icon slides with a gentle spring to the active
 * slot and the active icon pops. The pill moves on tap (optimistic) so the bar
 * responds before the next page has finished loading.
 */
export function BottomNav({ fiturAkses, globalEnabled, userShowBottomNav, onOpenMenu, menuOpen }: BottomNavProps) {
  const pathname = usePathname()
  const [pendingSlot, setPendingSlot] = useState<number | null>(null)
  useEffect(() => setPendingSlot(null), [pathname])

  if (!globalEnabled || !userShowBottomNav) return null

  const navItems = fiturAkses
    .filter(item => item.href !== '/dashboard' && item.is_active && item.is_bottomnav)
    .sort((a, b) => a.bottomnav_urutan - b.bottomnav_urutan)
    .slice(0, 4)

  const activeHref = [...navItems]
    .sort((a, b) => b.href.length - a.href.length)
    .find(item => pathname === item.href || pathname.startsWith(item.href + '/'))
    ?.href
  const midIndex = Math.ceil(navItems.length / 2)
  const slots: (FiturAkses | 'menu' | null)[] = [
    navItems.slice(0, midIndex)[0] ?? null,
    navItems.slice(0, midIndex)[1] ?? null,
    'menu',
    navItems.slice(midIndex)[0] ?? null,
    navItems.slice(midIndex)[1] ?? null,
  ]

  const routeSlot = activeHref ? slots.findIndex(s => s !== 'menu' && s?.href === activeHref) : -1
  const currentSlot = menuOpen ? MENU_SLOT : pendingSlot ?? (routeSlot >= 0 ? routeSlot : MENU_SLOT)

  const itemClass =
    'group relative z-10 flex h-full w-full min-w-0 flex-col items-center justify-center gap-1 rounded-xl outline-none transition-transform duration-150 active:scale-90 focus-visible:ring-2 focus-visible:ring-[#0e2a20]/30 motion-reduce:transition-none'

  const renderSlot = (slot: FiturAkses | 'menu' | null, index: number) => {
    if (!slot) return <div key={index} />
    const active = currentSlot === index
    const isMenu = slot === 'menu'
    const Icon = isMenu ? MenuList : getIcon(slot.icon)
    const label = isMenu ? 'Menu' : getMenuTitle(slot.title)

    const content = (
      <>
        <Icon
          aria-hidden="true"
          weight={isMenu ? 'bold' : undefined}
          className={cn(
            'h-[22px] w-[22px] transition-colors duration-300',
            active ? 'text-[var(--accent-ink)] nav-icon-pop' : 'text-[#8a948f] group-hover:text-[var(--accent-ink)]'
          )}
        />
        <span className={cn(
          'max-w-full truncate px-1 text-[10.5px] leading-3 transition-colors duration-300',
          active ? 'font-semibold text-[var(--accent-ink)]' : 'font-medium text-[#6b7670]'
        )}>
          {label}
        </span>
      </>
    )

    if (isMenu) {
      return (
        <button
          key={index}
          type="button"
          onClick={onOpenMenu}
          aria-label="Buka menu"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          className={itemClass}
        >
          {content}
        </button>
      )
    }
    return (
      <Link
        key={slot.href}
        href={slot.href}
        prefetch
        onClick={() => setPendingSlot(index)}
        aria-current={activeHref === slot.href ? 'page' : undefined}
        className={itemClass}
      >
        {content}
      </Link>
    )
  }

  return (
    <nav
      aria-label="Navigasi bawah"
      style={{ fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }}
      className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-[#eef0ee] bg-white/90 pb-[var(--sab)] backdrop-blur-xl md:hidden"
    >
      <div className="relative mx-auto grid h-[60px] max-w-lg grid-cols-5 px-2">
        {/* Sliding indicator: a pill centred behind the active icon */}
        <span
          aria-hidden="true"
          className="nav-indicator pointer-events-none absolute inset-y-[6px] left-2 flex justify-center px-1"
          style={{
            width: 'calc((100% - 1rem) / 5)',
            transform: `translateX(${currentSlot * 100}%)`,
          }}
        >
          <span className="h-full w-full max-w-[72px] rounded-2xl bg-[var(--accent-soft)]" />
        </span>
        {slots.map(renderSlot)}
      </div>
    </nav>
  )
}
