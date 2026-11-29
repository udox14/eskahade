'use client'

import { publicMediaUrl } from '@/lib/r2/references'

import { useState, useRef, useEffect } from 'react'
import { signOut } from './actions'
import { SignOut as LogOut, List as Menu, Gear as Settings, CaretDown as ChevronDown } from '@phosphor-icons/react'
import { cn } from '@/lib/utils'
import Link from 'next/link'
import { BrandWordmark } from '@/components/shared/brand-wordmark'
import { StaffNotificationBell } from '@/components/notifications/staff-notification-bell'

interface HeaderProps {
  userName: string
  userRole: string
  userRoles?: string[]
  avatarUrl?: string | null
  /** Current module name (e.g. "Hafalan"); falls back to the wordmark when null. */
  moduleTitle?: string | null
  /** Sidebar group of the module (e.g. "Pengajar"), shown small above the title. */
  moduleGroup?: string | null
  /** False while the page's own title is on screen; the header title fades in after it scrolls away. */
  showModuleTitle?: boolean
  /** Mobile menu button; only needed when the bottom nav (with its Menu button) is turned off. */
  showMenuButton?: boolean
  onMenuClick?: () => void
  onSidebarClick?: () => void
}

const ROLE_LABEL: Record<string, string> = {
  admin: 'Administrator',
  tester: 'Tester',
  wali_kelas: 'Wali Kelas',
  pengurus_asrama: 'Pengurus Asrama',
  akademik: 'Akademik',
  keamanan: 'Keamanan',
  dewan_santri: 'Dewan Santri',
  bendahara: 'Bendahara',
  sekpen: 'Sekretaris Pendidikan',
  pimpinan: 'Pimpinan',
}

export function Header({ userName, userRole, userRoles, avatarUrl, moduleTitle, moduleGroup, showModuleTitle = true, showMenuButton = false, onMenuClick }: HeaderProps) {
  const [isProfileOpen, setIsProfileOpen] = useState(false)
  const profileRef = useRef<HTMLDivElement>(null)
  const avatarSrc = publicMediaUrl(avatarUrl)
  const [avatarFailed, setAvatarFailed] = useState(false)
  // The error event can fire before hydration; re-check the loaded image once mounted.
  const checkAvatar = (img: HTMLImageElement | null) => {
    if (img && img.complete && img.naturalWidth === 0) setAvatarFailed(true)
  }

  const initials = userName.split(' ').map(n => n[0]).slice(0, 2).join('').toUpperCase()
  const effectiveRoles = (userRoles && userRoles.length > 0) ? userRoles : [userRole]
  const roleLabel = effectiveRoles.map(r => ROLE_LABEL[r] || r.replace('_', ' ')).join(' • ')
  const roleColor = 'text-[#6b7670]'
  const firstName = userName.split(' ')[0]


  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setIsProfileOpen(false)
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [])

  return (
    <header className="flex items-center justify-between w-full h-full px-0">

      {/* ── KIRI ── */}
      <div className="flex items-center gap-3 min-w-0">
        {/* Tombol menu mobile — hanya bila bottom nav dimatikan */}
        {showMenuButton && <button
          onClick={onMenuClick}
          aria-label="Buka menu"
          title="Buka menu"
          className="md:hidden flex h-9 w-9 items-center justify-center rounded-full bg-[#f3f6f4] text-[#0e2a20] hover:bg-[#e8eeea] transition duration-200 active:scale-95 motion-reduce:transition-none"
        >
          <Menu className="w-[18px] h-[18px]" weight="bold" />
        </button>}

        {/* Judul modul — muncul setelah judul halaman tergulir keluar layar. */}
        <div
          aria-hidden={moduleTitle ? !showModuleTitle : undefined}
          className={cn(
            'min-w-0 transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none',
            moduleTitle && !showModuleTitle ? 'pointer-events-none translate-y-1 opacity-0' : 'translate-y-0 opacity-100'
          )}
        >
          {moduleTitle ? (
            <span className="flex h-9 min-w-0 flex-col justify-center">
              {moduleGroup && (
                <span className="truncate text-[10.5px] font-semibold uppercase leading-none tracking-[0.08em] text-[#6b7670]">{moduleGroup}</span>
              )}
              <span className={cn('truncate text-[16px] font-extrabold leading-tight tracking-[-0.01em] text-[#0e2a20]', moduleGroup && 'mt-1')}>{moduleTitle}</span>
            </span>
          ) : (
            <BrandWordmark variant="app" tone="dark" />
          )}
        </div>
      </div>

      {/* ── KANAN ── */}
      <div className="flex items-center gap-1.5">

        {/* Notifikasi */}
        <StaffNotificationBell />

        {/* Divider */}
        <div className="hidden md:block w-px h-5 bg-[#e3e8e5] mx-1.5" />

        {/* Profil */}
        <div className="relative" ref={profileRef}>
          <button
            onClick={() => setIsProfileOpen(v => !v)}
            className={cn(
              'flex items-center gap-2.5 rounded-full p-0.5 md:pl-3 md:pr-1 transition-colors',
              isProfileOpen ? 'bg-[#eef2f0]' : 'hover:bg-[#f3f6f4]'
            )}
          >
            {/* Info nama — desktop */}
            <div className="hidden md:flex flex-col items-end leading-none">
              <span className="text-[13px] font-bold text-[#0e2a20]">{firstName}</span>
              <span className={cn('text-[11px] font-medium mt-1', roleColor)}>
                {roleLabel}
              </span>
            </div>

            {/* Avatar */}
            <div className="w-9 h-9 rounded-full overflow-hidden flex-shrink-0">
              {avatarSrc && !avatarFailed ? (
                <img src={avatarSrc} alt="" onError={() => setAvatarFailed(true)} ref={checkAvatar} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-[#0e2a20] flex items-center justify-center">
                  <span className="text-white font-bold text-[12px]">{initials}</span>
                </div>
              )}
            </div>

            <ChevronDown className={cn(
              'hidden w-3 h-3 text-slate-400 transition-transform duration-200',
              isProfileOpen && 'rotate-180'
            )} />
          </button>

          {/* Dropdown profil */}
          {isProfileOpen && (
            <div className="absolute right-0 top-12 w-60 bg-white rounded-2xl shadow-xl shadow-[#0e2a20]/10 border border-[#eef0ee] overflow-hidden z-50 p-1.5">
              {/* User info */}
              <div className="px-3 py-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full overflow-hidden flex-shrink-0">
                    {avatarSrc && !avatarFailed ? (
                      <img src={avatarSrc} alt="" onError={() => setAvatarFailed(true)} ref={checkAvatar} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full bg-[#0e2a20] flex items-center justify-center">
                        <span className="text-white font-bold text-[12px]">{initials}</span>
                      </div>
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-[14px] font-bold text-[#0e2a20] truncate">{userName}</p>
                    <p className={cn('text-[12px] font-medium', roleColor)}>{roleLabel}</p>
                  </div>
                </div>
              </div>

              {/* Menu */}
              <div className="border-t border-[#eef0ee] pt-1.5">
                <Link
                  href="/dashboard/profil"
                  onClick={() => setIsProfileOpen(false)}
                  className="flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium text-[#14211b] hover:bg-[#f3f6f4] transition-colors"
                >
                  <Settings className="w-4 h-4 text-[#6b7670]" />
                  Pengaturan Profil
                </Link>
              </div>

              <div>
                <form action={signOut}>
                  <button className="w-full flex h-10 items-center gap-3 rounded-xl px-3 text-[13px] font-medium text-rose-600 hover:bg-rose-50 transition-colors">
                    <LogOut className="w-4 h-4" />
                    Keluar
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>

      </div>
    </header>
  )
}
