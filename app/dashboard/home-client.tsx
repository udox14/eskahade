'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { StaffNotificationBell } from '@/components/notifications/staff-notification-bell'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowDown, ArrowUp, Megaphone, RefreshCw, Settings2, X } from 'lucide-react'
import type { FiturAkses } from '@/lib/cache/fitur-akses'
import { getIcon, getMenuTitle } from '@/lib/menu/config'
import { useDashboardSidebar } from '@/components/layout/menu-context'
import type { HeroConfig, TickerConfig } from '@/lib/dashboard/config'
import { BrandWordmark } from '@/components/shared/brand-wordmark'
import { saveDashboardShortcuts } from './actions'
import './home.css'

type Props = {
  userName: string
  avatarUrl: string | null
  primaryRoleLabel: string
  greeting: string
  dateLabel: string
  menu: FiturAkses[]
  initialShortcuts: FiturAkses[]
  hero: HeroConfig
  ticker: TickerConfig
}

const FONT = { fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }

const DEFAULT_HERO = '/dashboard-hero-default.webp'

function HeroPhoto({ hero }: { hero: HeroConfig }) {
  // Fall back to the bundled pesantren photo if the configured image fails.
  const [src, setSrc] = useState(hero.imageUrl || DEFAULT_HERO)
  const imgs = useRef<(HTMLImageElement | null)[]>([])
  useEffect(() => setSrc(hero.imageUrl || DEFAULT_HERO), [hero.imageUrl])
  // The error event can fire before hydration; re-check once mounted.
  useEffect(() => {
    if (imgs.current.some(img => img && img.complete && img.naturalWidth === 0)) setSrc(DEFAULT_HERO)
  }, [src])
  const image = (mode: 'desktop' | 'mobile') => {
    const crop = hero[mode]
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={src} alt="" aria-hidden="true"
        ref={el => { imgs.current[mode === 'desktop' ? 0 : 1] = el }}
        onError={() => setSrc(current => (current === DEFAULT_HERO ? current : DEFAULT_HERO))}
        className={`absolute inset-0 h-full w-full object-cover ${mode === 'desktop' ? 'hidden md:block' : 'md:hidden'}`}
        style={{ objectPosition: `${crop.x}% ${crop.y}%`, transform: `scale(${crop.zoom})` }} />
    )
  }
  return <>{image('desktop')}{image('mobile')}</>
}

export function HomeClient({ userName, avatarUrl, primaryRoleLabel, greeting, dateLabel, menu, initialShortcuts, hero, ticker }: Props) {
  const openSidebar = useDashboardSidebar()
  const router = useRouter()
  const [shortcuts, setShortcuts] = useState(initialShortcuts)
  const [draft, setDraft] = useState<number[]>([])
  const [filter, setFilter] = useState('')
  const [busy, setBusy] = useState<'shortcuts' | null>(null)
  const [isRefreshing, startRefresh] = useTransition()
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => setShortcuts(initialShortcuts), [initialShortcuts])
  const avatarRef = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const img = avatarRef.current
    setAvatarFailed(Boolean(img && img.complete && img.naturalWidth === 0))
  }, [avatarUrl])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const onClose = () => { setFilter(''); setDraft([]) }
    dialog.addEventListener('close', onClose)
    return () => dialog.removeEventListener('close', onClose)
  }, [])

  const editShortcuts = () => {
    setDraft(shortcuts.map(item => item.id))
    setMessage(null)
    dialogRef.current?.showModal()
  }
  const toggleDraft = (id: number) => {
    setDraft(current => current.includes(id) ? current.filter(value => value !== id) : current.length < 8 ? [...current, id] : current)
  }
  const moveDraft = (id: number, direction: number) => {
    const index = draft.indexOf(id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= draft.length) return
    const next = [...draft]
    ;[next[index], next[target]] = [next[target], next[index]]
    setDraft(next)
  }
  const saveShortcuts = async () => {
    setBusy('shortcuts')
    try {
      await saveDashboardShortcuts(draft)
      const byId = new Map(menu.map(item => [item.id, item]))
      setShortcuts(draft.map(id => byId.get(id)).filter((item): item is FiturAkses => !!item))
      dialogRef.current?.close()
      setMessage('Pintasan berhasil disimpan.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Gagal menyimpan pintasan.') }
    finally { setBusy(null) }
  }
  const refresh = () => {
    setMessage(null)
    startRefresh(() => router.refresh())
  }
  const initials = userName.trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase() || 'P'
  const filteredMenu = menu.filter(item => item.href !== '/dashboard' &&
    `${item.title} ${item.group_name}`.toLocaleLowerCase('id').includes(filter.toLocaleLowerCase('id')))
  const whiteText = hero.textColor === 'white'
  const glassBtn = whiteText
    ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
    : 'border-black/10 bg-white/60 text-[#0e2a20] hover:bg-white/80'

  // Mobile: kartu di dalam lembar. Desktop: bilah kaca tipis menempel di dasar foto hero.
  const renderTicker = (extraClass: string, frosted = false) => (
    <div
      className={'dashboard-ticker flex min-h-11 items-center overflow-hidden px-4 ' + extraClass + (ticker.followTheme ? (frosted ? ' bg-black/35 text-white backdrop-blur-md' : ' bg-[var(--accent-solid)] text-white') : '')}
      style={ticker.followTheme ? undefined : { backgroundColor: ticker.backgroundColor, color: ticker.textColor }}
    >
      <Megaphone className="mr-2.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="dashboard-ticker-window flex-1 overflow-hidden">
        <div className="dashboard-ticker-track whitespace-nowrap text-[13px] font-medium" aria-label={ticker.text}>
          {ticker.text}<span aria-hidden="true" className="mx-16">•</span><span aria-hidden="true">{ticker.text}</span>
        </div>
      </div>
    </div>
  )

  return (
    <div style={FONT} className="dashboard-home flex min-h-[100dvh] flex-col bg-white text-[#14211b]">
      {/* Hero: admin-configured photo with greeting and name */}
      <section className={'relative isolate h-[calc(300px+var(--sat))] overflow-hidden bg-[#0b1f18] sm:h-[calc(320px+var(--sat))] ' + (whiteText ? 'text-white' : 'text-[#0e2a20]')}>
        {/* Shared with landing/login for the enter-dashboard page transition. */}
        <div className="absolute inset-0 [view-transition-name:auth-photo]">
          <HeroPhoto hero={hero} />
          <div
            aria-hidden
            className={'absolute inset-0 ' + (whiteText
              ? 'bg-gradient-to-t from-[#07160f] via-[#07160f]/55 to-[#07160f]/20'
              : 'bg-gradient-to-t from-white/90 via-white/50 to-white/10')}
          />
        </div>
        <div className="relative z-10 mx-auto flex h-full max-w-6xl flex-col px-5 pb-12 md:pb-14 pt-[calc(1rem+var(--sat))] sm:px-8">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => { if (window.matchMedia('(max-width: 767px)').matches) openSidebar() }}
              aria-label="Buka menu"
              className="rounded-lg transition active:scale-95 [view-transition-name:auth-brand]"
            >
              <BrandWordmark variant="app" tone={whiteText ? 'light' : 'dark'} />
            </button>
            <div className="flex shrink-0 items-center gap-2">
              <button
                onClick={refresh}
                disabled={isRefreshing}
                title="Segarkan"
                aria-label="Segarkan dashboard"
                className={'flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition active:scale-95 disabled:opacity-60 ' + glassBtn}
              >
                <RefreshCw className={'h-4 w-4 ' + (isRefreshing ? 'animate-spin' : '')} aria-hidden="true" />
              </button>
              <StaffNotificationBell tone="overlay" />
            </div>
          </div>

          <div className="mt-auto flex w-full max-w-2xl items-center gap-4 [view-transition-name:auth-title]">
              <Link
                href="/dashboard/profil"
                aria-label="Profil saya"
                className={'flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full text-[22px] font-extrabold ring-2 transition active:scale-95 ' + (whiteText ? 'bg-white/15 text-white ring-white/30' : 'bg-white/70 text-[#0e2a20] ring-black/10')}
              >
                {avatarUrl && !avatarFailed ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img ref={avatarRef} src={avatarUrl} alt="" aria-hidden="true" onError={() => setAvatarFailed(true)} className="h-full w-full object-cover" />
                ) : <span aria-hidden="true">{initials}</span>}
              </Link>
              <div className="min-w-0">
                <p className={'text-[13px] font-medium ' + (whiteText ? 'text-white/75' : 'text-[#0e2a20]/65')}>{greeting}</p>
                <h1 className="truncate text-[23px] font-extrabold leading-tight tracking-[-0.02em]">{userName}</h1>
                <p className={'text-[13px] font-medium ' + (whiteText ? 'text-white/60' : 'text-[#0e2a20]/55')}>{primaryRoleLabel}</p>
              </div>
            </div>
        </div>
        {ticker.text && renderTicker('hidden md:flex absolute inset-x-0 bottom-0 z-20 min-h-10', true)}
      </section>

      {/* Sheet */}
      <div className="relative z-10 -mt-6 flex-1 rounded-t-[28px] bg-white md:mt-0 md:rounded-none [view-transition-name:auth-sheet]">
        <div className="mx-auto max-w-6xl space-y-6 px-5 pb-8 pt-6 sm:px-8">
          {ticker.text && renderTicker('md:hidden rounded-2xl')}

          {message && <p role="status" className="rounded-2xl bg-[#f3f6f4] px-4 py-3 text-[13px] text-[#0e2a20]">{message}</p>}

          <section aria-labelledby="shortcuts-heading">
            <div className="mb-4 flex items-end justify-between gap-3">
              <div>
                <h2 id="shortcuts-heading" className="text-[17px] font-extrabold tracking-[-0.01em] text-[#0e2a20]">Pintasan</h2>
                <p className="text-[12.5px] text-[#6b7670]">{dateLabel}</p>
              </div>
              <button
                onClick={editShortcuts}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#f3f6f4] px-3.5 text-[12.5px] font-semibold text-[#0e2a20] transition hover:bg-[#e8eeea] active:scale-95"
              >
                <Settings2 className="h-3.5 w-3.5" /> Atur
              </button>
            </div>

            {shortcuts.length ? (
              <div className="grid grid-cols-4 gap-x-3 gap-y-4 sm:grid-cols-6 lg:grid-cols-8">
                {shortcuts.map((item, index) => {
                  const Icon = getIcon(item.icon)
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      style={{ animationDelay: `${120 + index * 40}ms` }}
                      className="home-tile-in group flex flex-col items-center gap-2 rounded-2xl text-center focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0e2a20]"
                    >
                      <span className="flex h-16 w-full items-center justify-center rounded-[20px] bg-[var(--accent-soft)] text-[var(--accent-ink)] transition duration-200 group-hover:-translate-y-0.5 group-hover:bg-[var(--accent-soft-hover)] group-active:scale-95 motion-reduce:transform-none">
                        <Icon className="h-6 w-6" aria-hidden="true" />
                      </span>
                      <span className="line-clamp-2 px-0.5 text-[11.5px] font-medium leading-tight text-[#14211b]">{getMenuTitle(item.title)}</span>
                    </Link>
                  )
                })}
              </div>
            ) : (
              <button
                onClick={editShortcuts}
                className="w-full rounded-2xl border border-dashed border-[#cfd8d3] px-5 py-8 text-center text-[13px] text-[#6b7670] transition hover:bg-[#f7f9f8]"
              >
                Belum ada pintasan. Ketuk untuk memilih menu yang sering Anda pakai.
              </button>
            )}
          </section>
        </div>
      </div>

      <dialog
        ref={dialogRef}
        style={FONT}
        className="m-auto w-[min(94vw,560px)] max-h-[85dvh] overflow-hidden rounded-3xl bg-white p-0 text-[#14211b] shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm"
      >
        <div className="flex items-start justify-between px-6 pb-3 pt-6">
          <div>
            <h2 className="text-[19px] font-extrabold tracking-[-0.01em] text-[#0e2a20]">Atur pintasan</h2>
            <p className="mt-0.5 text-[13px] text-[#6b7670]">Pilih hingga 8 menu yang paling sering Anda pakai.</p>
          </div>
          <button onClick={() => dialogRef.current?.close()} aria-label="Tutup" className="-mr-2 -mt-1 flex h-9 w-9 items-center justify-center rounded-full hover:bg-[#f3f6f4]"><X className="h-5 w-5" /></button>
        </div>
        {message && <p role="alert" className="mx-6 mb-2 rounded-xl bg-rose-50 px-3 py-2 text-[13px] text-rose-800">{message}</p>}
        <div className="max-h-[58dvh] overflow-y-auto px-6 pb-4">
          <input
            value={filter}
            onChange={event => setFilter(event.target.value)}
            placeholder="Cari menu"
            aria-label="Cari menu"
            className="mb-4 h-11 w-full rounded-xl border border-[#e3e7e5] bg-[#f5f7f6] px-4 text-[14px] outline-none transition focus:border-[#0e2a20] focus:bg-white focus:ring-4 focus:ring-[#0e2a20]/10"
          />
          {draft.length > 0 && (
            <div className="mb-5">
              <p className="mb-2 text-[12px] font-semibold text-[#6b7670]">Dipilih · {draft.length}/8</p>
              <div className="space-y-1.5">
                {draft.map(id => {
                  const item = menu.find(value => value.id === id)
                  if (!item) return null
                  return (
                    <div key={id} className="flex items-center gap-1 rounded-xl bg-[#e8f3ec] py-1.5 pl-3.5 pr-1.5 text-[14px] font-medium text-[#0e2a20]">
                      <span className="flex-1">{getMenuTitle(item.title)}</span>
                      <button onClick={() => moveDraft(id, -1)} aria-label={`Naikkan ${item.title}`} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/60"><ArrowUp className="h-4 w-4" /></button>
                      <button onClick={() => moveDraft(id, 1)} aria-label={`Turunkan ${item.title}`} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/60"><ArrowDown className="h-4 w-4" /></button>
                      <button onClick={() => toggleDraft(id)} aria-label={`Hapus ${item.title}`} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/60"><X className="h-4 w-4" /></button>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          <div className="space-y-0.5">
            {filteredMenu.map(item => (
              <label key={item.id} className="flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] hover:bg-[#f5f7f6] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                <input type="checkbox" className="h-4 w-4 accent-[#0e2a20]" checked={draft.includes(item.id)} disabled={!draft.includes(item.id) && draft.length >= 8} onChange={() => toggleDraft(item.id)} />
                <span className="flex-1 font-medium">{getMenuTitle(item.title)}</span>
                <span className="text-[12px] text-[#6b7670]">{item.group_name}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="flex gap-2 border-t border-[#eef0ee] px-6 py-4">
          <button onClick={() => dialogRef.current?.close()} className="h-11 flex-1 rounded-full text-[14px] font-semibold text-[#0e2a20] hover:bg-[#f3f6f4]">Batal</button>
          <button disabled={!!busy} onClick={saveShortcuts} className="h-11 flex-1 rounded-full bg-[#0e2a20] text-[14px] font-bold text-white transition hover:bg-[#143a2c] disabled:opacity-50">Simpan</button>
        </div>
      </dialog>
    </div>
  )
}
