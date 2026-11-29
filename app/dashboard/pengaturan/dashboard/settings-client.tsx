'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { ArrowDown, ArrowUp, ImageIcon, ImagePlus, LayoutGrid, Loader2, Megaphone, Monitor, Smartphone } from 'lucide-react'
import { DASHBOARD_ROLES, DASHBOARD_WIDGETS, type DashboardWidgetKey } from '@/lib/dashboard/catalog'
import type { HeroConfig, TickerConfig } from '@/lib/dashboard/config'
import { BrandWordmark } from '@/components/shared/brand-wordmark'
import { saveDashboardHero, saveDashboardRoleWidgets, saveDashboardTicker } from './actions'

type Props = {
  appearance: { hero: HeroConfig; ticker: TickerConfig }
  selections: Record<string, DashboardWidgetKey[]>
}

const FONT = { fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }
const prettyRole = (role: string) => role.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

const primaryBtn =
  'inline-flex h-11 items-center justify-center gap-2 rounded-full bg-[#0e2a20] px-5 text-[14px] font-bold text-white transition hover:bg-[#143a2c] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50'
const secondaryBtn =
  'inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full bg-[#f3f6f4] px-5 text-[14px] font-semibold text-[#0e2a20] transition hover:bg-[#e8eeea] active:scale-[0.99]'

function Section({ icon: Icon, title, description, children, footer }: {
  icon: typeof ImageIcon
  title: string
  description: string
  children: React.ReactNode
  footer?: React.ReactNode
}) {
  return (
    <section className="overflow-hidden rounded-3xl border border-[#eef0ee] bg-white">
      <div className="flex items-start gap-3 px-5 pt-5 sm:px-6 sm:pt-6">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-[16px] font-extrabold text-[#0e2a20]">{title}</h2>
          <p className="mt-0.5 text-[13px] leading-relaxed text-[#6b7670]">{description}</p>
        </div>
      </div>
      <div className="px-5 py-5 sm:px-6">{children}</div>
      {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#eef0ee] bg-[#fafbfa] px-5 py-4 sm:px-6">{footer}</div>}
    </section>
  )
}

/** Mirrors the real dashboard hero: photo, wordmark, greeting, name and the sheet edge. */
function HeroPreview({ url, hero, mode }: { url: string; hero: HeroConfig; mode: 'desktop' | 'mobile' }) {
  const crop = hero[mode]
  const white = hero.textColor === 'white'
  const mobile = mode === 'mobile'
  // Fall back to the bundled photo if the stored image cannot be loaded (same as the home page).
  const [failed, setFailed] = useState<string | null>(null)
  const src = failed === url ? '/dashboard-hero-default.webp' : url
  return (
    <div className={`relative overflow-hidden bg-[#0b1f18] ${mobile ? 'mx-auto aspect-[9/14] w-full max-w-[260px] rounded-[28px] ring-[6px] ring-[#14211b]' : 'aspect-[16/6] w-full rounded-2xl'}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="Pratinjau hero" className="absolute inset-0 h-full w-full object-cover"
        ref={img => { if (img && img.complete && img.naturalWidth === 0 && src === url) setFailed(url) }}
        onError={() => { if (src === url) setFailed(url) }}
        style={{ objectPosition: `${crop.x}% ${crop.y}%`, transform: `scale(${crop.zoom})` }} />
      <div className={`absolute inset-0 ${white ? 'bg-gradient-to-t from-[#07160f] via-[#07160f]/55 to-[#07160f]/20' : 'bg-gradient-to-t from-white/90 via-white/50 to-white/10'}`} />
      <div className={`absolute inset-x-0 top-0 p-4 ${mobile ? 'origin-top-left scale-[0.8]' : ''}`}>
        <BrandWordmark tone={white ? 'light' : 'dark'} />
      </div>
      <div className={`absolute left-4 ${mobile ? 'bottom-[22%]' : 'bottom-9'} ${white ? 'text-white' : 'text-[#0e2a20]'}`}>
        <p className={`${mobile ? 'text-[11px]' : 'text-[13px]'} font-medium opacity-75`}>Selamat pagi,</p>
        <p className={`${mobile ? 'text-[20px]' : 'text-[28px]'} font-extrabold leading-tight tracking-[-0.02em]`}>Ahmad Fauzi</p>
        <p className={`${mobile ? 'text-[10px]' : 'text-[12px]'} font-semibold opacity-70`}>Administrator</p>
      </div>
      <div className={`absolute inset-x-0 bottom-0 rounded-t-[20px] bg-white ${mobile ? 'h-[16%]' : 'h-5'}`} />
    </div>
  )
}

function Slider({ label, value, min, max, step, format, onChange }: {
  label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void
}) {
  return (
    <label className="block">
      <span className="flex items-center justify-between text-[13px]">
        <span className="font-semibold text-[#0e2a20]">{label}</span>
        <span className="rounded-full bg-[#f3f6f4] px-2 py-0.5 text-[12px] font-semibold tabular-nums text-[#4d5a53]">{format(value)}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))}
        className="mt-2 w-full accent-[var(--accent-solid)]" />
    </label>
  )
}

function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string; icon?: typeof Monitor }[]; onChange: (v: T) => void; label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full bg-[#f3f6f4] p-1">
      {options.map(({ value: v, label: l, icon: Icon }) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold transition ${value === v ? 'bg-white text-[#0e2a20] shadow-sm' : 'text-[#6b7670] hover:text-[#0e2a20]'}`}>
          {Icon && <Icon className="h-4 w-4" />}{l}
        </button>
      ))}
    </div>
  )
}

export function DashboardSettingsClient({ appearance, selections }: Props) {
  const [hero, setHero] = useState(appearance.hero)
  const [ticker, setTicker] = useState(appearance.ticker)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [cropMode, setCropMode] = useState<'desktop' | 'mobile'>('mobile')
  const [role, setRole] = useState<string>('admin')
  const [roleWidgets, setRoleWidgets] = useState(selections)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl) }, [previewUrl])

  const selected = roleWidgets[role] ?? []
  const updateCrop = (mode: 'desktop' | 'mobile', field: 'x' | 'y' | 'zoom', value: number) => {
    setHero(current => ({ ...current, [mode]: { ...current[mode], [field]: value } }))
  }
  const onImage = (file: File | undefined) => {
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 8_000_000) {
      toast.error('Pilih gambar PNG, JPEG, atau WebP maksimal 8 MB.')
      return
    }
    setImageFile(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  const saveHero = async () => {
    setBusy('hero')
    try {
      if (imageFile) {
        const form = new FormData()
        form.set('file', imageFile)
        form.set('config', JSON.stringify({ textColor: hero.textColor, desktop: hero.desktop, mobile: hero.mobile }))
        const response = await fetch('/api/dashboard/hero', { method: 'POST', body: form })
        const result = await response.json() as { url?: string; hero?: HeroConfig; error?: string }
        if (!response.ok || !result.url) throw new Error(result.error || 'Gagal mengunggah gambar.')
        setHero(result.hero ?? { ...hero, imageUrl: result.url })
        setImageFile(null)
        setPreviewUrl(null)
      } else {
        setHero(await saveDashboardHero({ textColor: hero.textColor, desktop: hero.desktop, mobile: hero.mobile }))
      }
      toast.success('Hero berhasil disimpan')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan hero.') }
    finally { setBusy(null) }
  }

  const saveTicker = async () => {
    setBusy('ticker')
    try { setTicker(await saveDashboardTicker(ticker)); toast.success('Running text berhasil disimpan') }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan running text.') }
    finally { setBusy(null) }
  }

  const toggleWidget = (key: DashboardWidgetKey) => {
    setRoleWidgets(current => ({ ...current, [role]: selected.includes(key) ? selected.filter(item => item !== key) : [...selected, key] }))
  }
  const moveWidget = (key: DashboardWidgetKey, direction: number) => {
    const index = selected.indexOf(key)
    const target = index + direction
    if (index < 0 || target < 0 || target >= selected.length) return
    const next = [...selected]
    ;[next[index], next[target]] = [next[target], next[index]]
    setRoleWidgets(current => ({ ...current, [role]: next }))
  }
  const saveWidgets = async () => {
    setBusy('widgets')
    try { await saveDashboardRoleWidgets(role, selected); toast.success(`Widget untuk ${prettyRole(role)} berhasil disimpan`) }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Gagal menyimpan widget.') }
    finally { setBusy(null) }
  }

  const crop = hero[cropMode]

  return (
    <div style={FONT} className="mx-auto max-w-4xl space-y-5 text-[#14211b]">
      <header className="pb-1">
        <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.02em] text-[#0e2a20] sm:text-[30px]">Pengaturan Dashboard</h1>
        <p className="mt-1 text-[14px] text-[#6b7670]">Atur tampilan beranda untuk seluruh pengguna dan widget untuk tiap peran.</p>
      </header>

      {/* ── HERO ── */}
      <Section
        icon={ImageIcon}
        title="Gambar hero"
        description="Foto di bagian atas beranda. Atur potongannya untuk tampilan HP dan desktop secara terpisah."
        footer={<>
          <label className={secondaryBtn}>
            <ImagePlus className="h-4 w-4" /> {imageFile ? 'Ganti lagi' : 'Ganti gambar'}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={event => onImage(event.target.files?.[0])} />
          </label>
          <button disabled={!!busy} onClick={saveHero} className={primaryBtn}>
            {busy === 'hero' && <Loader2 className="h-4 w-4 animate-spin" />} Simpan hero
          </button>
        </>}
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <Segmented label="Tampilan" value={cropMode} onChange={setCropMode} options={[
            { value: 'mobile', label: 'HP', icon: Smartphone },
            { value: 'desktop', label: 'Desktop', icon: Monitor },
          ]} />
          {imageFile && <span className="rounded-full bg-amber-50 px-3 py-1 text-[12px] font-semibold text-amber-700">Gambar baru belum disimpan</span>}
        </div>

        <div className={`grid gap-6 ${cropMode === 'mobile' ? 'md:grid-cols-[260px_1fr] md:items-center' : ''}`}>
          <HeroPreview url={previewUrl ?? hero.imageUrl} hero={hero} mode={cropMode} />

          <div className="space-y-5">
            <Slider label="Geser kiri–kanan" value={crop.x} min={0} max={100} step={1} format={v => `${v}%`} onChange={v => updateCrop(cropMode, 'x', v)} />
            <Slider label="Geser atas–bawah" value={crop.y} min={0} max={100} step={1} format={v => `${v}%`} onChange={v => updateCrop(cropMode, 'y', v)} />
            <Slider label="Perbesar" value={crop.zoom} min={1} max={2.5} step={0.05} format={v => `${v.toFixed(2)}×`} onChange={v => updateCrop(cropMode, 'zoom', v)} />
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[13px] font-semibold text-[#0e2a20]">Warna tulisan</span>
              <Segmented label="Warna tulisan hero" value={hero.textColor} onChange={v => setHero(current => ({ ...current, textColor: v }))} options={[
                { value: 'white', label: 'Putih' },
                { value: 'black', label: 'Gelap' },
              ]} />
            </div>
          </div>
        </div>
      </Section>

      {/* ── RUNNING TEXT ── */}
      <Section
        icon={Megaphone}
        title="Running text"
        description="Pengumuman berjalan di beranda. Kosongkan isinya untuk menyembunyikan."
        footer={
          <button disabled={!!busy} onClick={saveTicker} className={primaryBtn}>
            {busy === 'ticker' && <Loader2 className="h-4 w-4 animate-spin" />} Simpan running text
          </button>
        }
      >
        <div className="space-y-4">
          <label className="block">
            <span className="flex items-center justify-between text-[13px]">
              <span className="font-semibold text-[#0e2a20]">Isi pengumuman</span>
              <span className="text-[12px] tabular-nums text-[#8a948f]">{ticker.text.length}/500</span>
            </span>
            <textarea maxLength={500} rows={3} value={ticker.text}
              onChange={event => setTicker(current => ({ ...current, text: event.target.value }))}
              className="mt-1.5 w-full resize-none rounded-xl border border-[#e3e7e5] bg-[#f5f7f6] p-4 text-[14.5px] leading-relaxed outline-none transition focus:border-[#0e2a20] focus:bg-white focus:ring-4 focus:ring-[#0e2a20]/10" />
          </label>

          <div className="flex items-center justify-between gap-4 rounded-2xl bg-[#f5f7f6] px-4 py-3.5">
            <div>
              <p className="text-[14px] font-semibold text-[#0e2a20]">Ikuti tema</p>
              <p className="mt-0.5 text-[12.5px] text-[#6b7670]">Latar gelap dengan teks putih, mengikuti warna tema pilihan tiap pengguna.</p>
            </div>
            <button type="button" role="switch" aria-checked={ticker.followTheme} aria-label="Ikuti tema"
              onClick={() => setTicker(current => ({ ...current, followTheme: !current.followTheme }))}
              className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 ${ticker.followTheme ? 'bg-[#0e2a20]' : 'bg-[#d5dbd8]'}`}>
              <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${ticker.followTheme ? 'translate-x-6' : 'translate-x-1'}`} />
            </button>
          </div>

          {!ticker.followTheme && (
            <div className="grid grid-cols-2 gap-3">
              {([['backgroundColor', 'Warna latar'], ['textColor', 'Warna teks']] as const).map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-3 rounded-2xl border border-[#e3e7e5] px-3 py-2.5">
                  <input type="color" value={ticker[key]} onChange={event => setTicker(current => ({ ...current, [key]: event.target.value }))}
                    className="h-9 w-9 shrink-0 cursor-pointer rounded-lg border-0 bg-transparent p-0" />
                  <span className="min-w-0">
                    <span className="block text-[13px] font-semibold text-[#0e2a20]">{label}</span>
                    <span className="block text-[12px] uppercase tabular-nums text-[#8a948f]">{ticker[key]}</span>
                  </span>
                </label>
              ))}
            </div>
          )}

          <div>
            <p className="mb-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[#8a948f]">Pratinjau</p>
            <div
              className={'flex min-h-11 items-center gap-2.5 overflow-hidden rounded-2xl px-4 py-2.5 ' + (ticker.followTheme ? 'bg-[var(--accent-solid)] text-white' : '')}
              style={ticker.followTheme ? undefined : { backgroundColor: ticker.backgroundColor, color: ticker.textColor }}
            >
              <Megaphone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate text-[13px] font-medium">{ticker.text || 'Pratinjau pengumuman akan tampil di sini.'}</span>
            </div>
          </div>
        </div>
      </Section>

      {/* ── WIDGET ── */}
      <Section
        icon={LayoutGrid}
        title="Widget per peran"
        description="Widget tetap mengikuti izin menu dan cakupan data masing-masing pengguna."
        footer={
          <button disabled={!!busy} onClick={saveWidgets} className={primaryBtn}>
            {busy === 'widgets' && <Loader2 className="h-4 w-4 animate-spin" />} Simpan widget
          </button>
        }
      >
        <p className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-[13px] leading-relaxed text-amber-800">
          Widget beranda sedang ditunda dan belum ditampilkan. Pilihan per peran tetap tersimpan untuk dipakai kembali.
        </p>

        <label className="block">
          <span className="text-[13px] font-semibold text-[#0e2a20]">Peran</span>
          <select value={role} onChange={event => setRole(event.target.value)}
            className="mt-1.5 h-12 w-full rounded-xl border border-[#e3e7e5] bg-[#f5f7f6] px-4 text-[14.5px] outline-none transition focus:border-[#0e2a20] focus:bg-white focus:ring-4 focus:ring-[#0e2a20]/10 sm:w-72">
            {DASHBOARD_ROLES.map(item => <option key={item} value={item}>{prettyRole(item)}</option>)}
          </select>
        </label>

        <div className="mt-5 grid gap-5 md:grid-cols-2">
          <div>
            <p className="mb-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[#8a948f]">Ditampilkan · {selected.length}</p>
            <div className="space-y-1.5">
              {selected.length === 0 && <p className="rounded-2xl border border-dashed border-[#d5dbd8] px-4 py-5 text-center text-[13px] text-[#6b7670]">Belum ada widget untuk peran ini.</p>}
              {selected.map((key, index) => {
                const widget = DASHBOARD_WIDGETS.find(item => item.key === key)
                if (!widget) return null
                return (
                  <div key={key} className="flex items-center gap-2 rounded-2xl bg-[var(--accent-soft)] py-1.5 pl-3 pr-1.5">
                    <span className="w-5 text-center text-[12px] font-bold tabular-nums text-[var(--accent-ink)]">{index + 1}</span>
                    <label className="flex flex-1 cursor-pointer items-center gap-2.5 text-[14px] font-medium text-[#0e2a20]">
                      <input type="checkbox" checked onChange={() => toggleWidget(key)} className="h-4 w-4 accent-[var(--accent-solid)]" />{widget.title}
                    </label>
                    <button disabled={index === 0} aria-label={'Naikkan ' + widget.title} onClick={() => moveWidget(key, -1)} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/70 disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
                    <button disabled={index === selected.length - 1} aria-label={'Turunkan ' + widget.title} onClick={() => moveWidget(key, 1)} className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/70 disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
                  </div>
                )
              })}
            </div>
          </div>
          <div>
            <p className="mb-2 text-[12px] font-bold uppercase tracking-[0.06em] text-[#8a948f]">Tersedia</p>
            <div className="space-y-0.5">
              {DASHBOARD_WIDGETS.filter(widget => !selected.includes(widget.key)).map(widget => (
                <label key={widget.key} className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-[14px] hover:bg-[#f5f7f6]">
                  <input type="checkbox" checked={false} onChange={() => toggleWidget(widget.key)} className="h-4 w-4 accent-[var(--accent-solid)]" />{widget.title}
                </label>
              ))}
              {DASHBOARD_WIDGETS.every(widget => selected.includes(widget.key)) && (
                <p className="px-3 py-2.5 text-[13px] text-[#6b7670]">Semua widget sudah dipilih.</p>
              )}
            </div>
          </div>
        </div>
      </Section>
    </div>
  )
}
