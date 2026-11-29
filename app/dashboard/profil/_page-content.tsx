'use client'

import { useState, useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { getProfilData, updateProfil, updatePassword, uploadAvatar, toggleShowBottomNav } from './actions'
import { signOut } from '@/components/layout/actions'
import { compressImageFile } from '@/lib/image/compress-client'
import { ROLE_LABEL as MENU_ROLE_LABEL } from '@/lib/menu/role-label'
import {
  Camera, ChevronDown, Eye, EyeOff, Building2, KeyRound, Loader2, LogOut, Mail, Phone, Smartphone, UserRound,
} from 'lucide-react'

type ProfilData = {
  id: string
  email: string
  full_name: string | null
  role: string
  asrama_binaan: string | null
  avatar_url: string | null
  phone: string | null
  show_bottomnav: number | null
}

const FONT = { fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }

const roleLabel = (role: string) =>
  (MENU_ROLE_LABEL as Record<string, string>)[role] ?? role.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())

const inputClass =
  'mt-1.5 h-12 w-full rounded-xl border border-[#e3e7e5] bg-[#f5f7f6] px-4 text-[15px] text-[#14211b] outline-none transition placeholder:text-[#a3aca7] focus:border-[#0e2a20] focus:bg-white focus:ring-4 focus:ring-[#0e2a20]/10 disabled:cursor-not-allowed disabled:text-[#8a948f]'
const labelClass = 'block text-[13px] font-semibold text-[#0e2a20]'
const primaryBtn =
  'flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#0e2a20] text-[14.5px] font-bold text-white transition hover:bg-[#143a2c] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40'

function Section({ title, icon: Icon, children }: { title: string; icon: typeof UserRound; children: React.ReactNode }) {
  return (
    <section className="rounded-3xl border border-[#eef0ee] bg-white p-5 sm:p-6">
      <h2 className="mb-4 flex items-center gap-2.5 text-[15px] font-extrabold text-[#0e2a20]">
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#e8f3ec] text-[#0e2a20]">
          <Icon className="h-4 w-4" />
        </span>
        {title}
      </h2>
      {children}
    </section>
  )
}

export default function ProfilPage() {
  const [profil, setProfil] = useState<ProfilData | null>(null)
  const [loading, setLoading] = useState(true)
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [uploadingAvatar, setUploadingAvatar] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const [nama, setNama] = useState('')
  const [phone, setPhone] = useState('')
  const [savingInfo, setSavingInfo] = useState(false)

  const [pwOpen, setPwOpen] = useState(false)
  const [pwCurrent, setPwCurrent] = useState('')
  const [pwNew, setPwNew] = useState('')
  const [pwConfirm, setPwConfirm] = useState('')
  const [savingPw, setSavingPw] = useState(false)
  const [showPw, setShowPw] = useState(false)
  const [showBottomNav, setShowBottomNav] = useState(true)
  const [togglingNav, setTogglingNav] = useState(false)

  useEffect(() => {
    getProfilData().then(data => {
      if (data) {
        setProfil(data); setNama(data.full_name || ''); setPhone(data.phone || '')
        setAvatarPreview(data.avatar_url || null)
        setShowBottomNav(data.show_bottomnav !== 0) // null atau 1 → aktif, 0 → nonaktif
      }
      setLoading(false)
    })
  }, [])

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) { toast.error('File harus berupa gambar'); return }
    if (file.size > 10 * 1024 * 1024) { toast.error('Ukuran file maksimal 10MB'); return }

    setUploadingAvatar(true)
    try {
      const compressedBase64 = await compressImageFile(file, {
        maxWidth: 800,
        maxHeight: 800,
        quality: 0.78,
        mimeType: 'image/jpeg',
      })
      setAvatarFailed(false)
      setAvatarPreview(compressedBase64)

      const compressedBlob = await fetch(compressedBase64).then(res => res.blob())
      if (compressedBlob.size > 2 * 1024 * 1024) {
        toast.error('Foto masih terlalu besar setelah dikompres')
        setAvatarPreview(profil?.avatar_url || null)
        return
      }

      const fd = new FormData()
      fd.append('file', compressedBlob, 'avatar.jpg')
      const res = await uploadAvatar(fd)
      if ('error' in res) {
        toast.error(res.error as string)
        setAvatarPreview(profil?.avatar_url || null)
        return
      }

      toast.success('Foto profil diperbarui')
      setProfil(p => p ? { ...p, avatar_url: res.url } : p)
      setAvatarPreview(res.url)
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'Gagal memproses foto')
      setAvatarPreview(profil?.avatar_url || null)
    } finally {
      setUploadingAvatar(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const handleSaveInfo = async () => {
    setSavingInfo(true)
    const res = await updateProfil({ full_name: nama, phone })
    setSavingInfo(false)
    if ('error' in res) { toast.error(res.error as string); return }
    toast.success('Profil berhasil disimpan')
    setProfil(p => p ? { ...p, full_name: nama, phone } : p)
  }

  const handleChangePassword = async () => {
    if (!pwCurrent || !pwNew || !pwConfirm) { toast.error('Semua kolom kata sandi harus diisi'); return }
    setSavingPw(true)
    const res = await updatePassword({ current: pwCurrent, new: pwNew, confirm: pwConfirm })
    setSavingPw(false)
    if ('error' in res) { toast.error(res.error as string); return }
    toast.success('Kata sandi berhasil diubah')
    setPwCurrent(''); setPwNew(''); setPwConfirm(''); setPwOpen(false)
  }

  const toggleNav = async () => {
    const next = !showBottomNav
    setTogglingNav(true)
    setShowBottomNav(next)
    await toggleShowBottomNav(next)
    setTogglingNav(false)
    toast.success(`Navigasi bawah ${next ? 'diaktifkan' : 'dinonaktifkan'}`)
  }

  const initials = (profil?.full_name || '?').split(' ').map((n: string) => n[0]).slice(0, 2).join('').toUpperCase()
  const pwStrength = pwNew.length === 0 ? 0 : pwNew.length < 6 ? 1 : pwNew.length < 10 ? 2 : 3
  const infoDirty = !!profil && (nama !== (profil.full_name || '') || phone !== (profil.phone || ''))
  const showPhoto = avatarPreview && !avatarFailed

  if (loading) {
    return <div className="flex h-64 items-center justify-center"><Loader2 className="h-7 w-7 animate-spin text-[#8a948f]" /></div>
  }

  return (
    <div style={FONT} className="mx-auto max-w-5xl text-[#14211b]">
      <div className="grid gap-5 lg:grid-cols-[320px_1fr] lg:items-start lg:gap-6">

        {/* ── IDENTITAS ── */}
        <aside className="flex flex-col items-center rounded-3xl border border-[#eef0ee] bg-white px-6 pb-6 pt-8 text-center lg:sticky lg:top-6">
          <div className="relative">
            <div className="flex h-28 w-28 items-center justify-center overflow-hidden rounded-full bg-[#0e2a20] ring-4 ring-[#e8f3ec]">
              {showPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarPreview}
                  alt=""
                  ref={img => { if (img && img.complete && img.naturalWidth === 0) setAvatarFailed(true) }}
                  onError={() => setAvatarFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-[34px] font-extrabold text-white">{initials}</span>
              )}
              {uploadingAvatar && (
                <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/55">
                  <Loader2 className="h-6 w-6 animate-spin text-white" />
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploadingAvatar}
              aria-label="Ganti foto profil"
              className="absolute bottom-0.5 right-0.5 flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#0e2a20] shadow-md ring-1 ring-[#e3e7e5] transition hover:bg-[#f3f6f4] active:scale-95 disabled:opacity-60"
            >
              <Camera className="h-4 w-4" />
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleAvatarChange} />
          </div>

          <h1 className="mt-4 text-[22px] font-extrabold leading-tight tracking-[-0.02em] text-[#0e2a20]">{profil?.full_name || '—'}</h1>
          <span className="mt-2 inline-flex rounded-full bg-[#e8f3ec] px-3 py-1 text-[12px] font-bold text-[#0e2a20]">
            {roleLabel(profil?.role || '')}
          </span>

          <div className="mt-5 w-full space-y-2 border-t border-[#eef0ee] pt-4 text-left">
            <p className="flex items-center gap-2.5 text-[13px] text-[#4d5a53]">
              <Mail className="h-4 w-4 shrink-0 text-[#8a948f]" />
              <span className="truncate">{profil?.email}</span>
            </p>
            {profil?.phone && (
              <p className="flex items-center gap-2.5 text-[13px] text-[#4d5a53]">
                <Phone className="h-4 w-4 shrink-0 text-[#8a948f]" />
                {profil.phone}
              </p>
            )}
            {profil?.asrama_binaan && (
              <p className="flex items-center gap-2.5 text-[13px] text-[#4d5a53]">
                <Building2 className="h-4 w-4 shrink-0 text-[#8a948f]" />
                Asrama {profil.asrama_binaan}
              </p>
            )}
          </div>

          <form action={signOut} className="mt-5 hidden w-full lg:block">
            <button className="flex h-11 w-full items-center justify-center gap-2 rounded-full text-[14px] font-semibold text-rose-600 transition hover:bg-rose-50">
              <LogOut className="h-4 w-4" /> Keluar
            </button>
          </form>
        </aside>

        {/* ── PENGATURAN ── */}
        <div className="space-y-5">
          <Section title="Informasi akun" icon={UserRound}>
            <div className="space-y-4">
              <div>
                <label htmlFor="profil-nama" className={labelClass}>Nama lengkap</label>
                <input id="profil-nama" value={nama} onChange={e => setNama(e.target.value)} className={inputClass} placeholder="Nama lengkap" />
              </div>
              <div>
                <label htmlFor="profil-hp" className={labelClass}>No. HP / WhatsApp</label>
                <input id="profil-hp" value={phone} onChange={e => setPhone(e.target.value)} className={inputClass} placeholder="08xxxxxxxxxx" type="tel" inputMode="tel" />
              </div>
              <div>
                <label htmlFor="profil-email" className={labelClass}>Email</label>
                <input id="profil-email" value={profil?.email || ''} disabled className={inputClass} />
                <p className="mt-1.5 text-[12px] text-[#8a948f]">Email dipakai untuk masuk dan tidak dapat diubah.</p>
              </div>
              <button onClick={handleSaveInfo} disabled={savingInfo || !infoDirty} className={primaryBtn}>
                {savingInfo && <Loader2 className="h-4 w-4 animate-spin" />}
                {infoDirty ? 'Simpan perubahan' : 'Tidak ada perubahan'}
              </button>
            </div>
          </Section>

          <Section title="Keamanan" icon={KeyRound}>
            <button
              type="button"
              onClick={() => setPwOpen(v => !v)}
              aria-expanded={pwOpen}
              className="flex w-full items-center justify-between gap-3 rounded-2xl bg-[#f5f7f6] px-4 py-3.5 text-left transition hover:bg-[#eef2f0]"
            >
              <span>
                <span className="block text-[14px] font-semibold text-[#0e2a20]">Ganti kata sandi</span>
                <span className="mt-0.5 block text-[12.5px] text-[#6b7670]">Gunakan minimal 10 karakter agar lebih aman.</span>
              </span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-[#6b7670] transition-transform duration-300 ${pwOpen ? 'rotate-180' : ''}`} />
            </button>

            <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${pwOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
              <div className="min-w-0 overflow-hidden">
                <div className="space-y-4 pt-4">
                  {([
                    { id: 'pw-current', label: 'Kata sandi saat ini', val: pwCurrent, set: setPwCurrent, auto: 'current-password' },
                    { id: 'pw-new', label: 'Kata sandi baru', val: pwNew, set: setPwNew, auto: 'new-password' },
                    { id: 'pw-confirm', label: 'Ulangi kata sandi baru', val: pwConfirm, set: setPwConfirm, auto: 'new-password' },
                  ]).map(({ id, label, val, set, auto }) => (
                    <div key={id}>
                      <label htmlFor={id} className={labelClass}>{label}</label>
                      <div className="relative">
                        <input
                          id={id}
                          type={showPw ? 'text' : 'password'}
                          autoComplete={auto}
                          value={val}
                          onChange={e => set(e.target.value)}
                          className={`${inputClass} pr-12`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPw(v => !v)}
                          aria-label={showPw ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                          className="absolute right-1 top-1/2 mt-[3px] flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#6b7670] transition hover:text-[#0e2a20]"
                        >
                          {showPw ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
                        </button>
                      </div>
                      {id === 'pw-new' && pwNew && (
                        <div className="mt-2 flex items-center gap-3">
                          <div className="flex flex-1 gap-1.5">
                            {[1, 2, 3].map(i => (
                              <div key={i} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${
                                pwStrength >= i ? (pwStrength === 1 ? 'bg-rose-500' : pwStrength === 2 ? 'bg-amber-500' : 'bg-emerald-600') : 'bg-[#eef2f0]'
                              }`} />
                            ))}
                          </div>
                          <span className="text-[12px] font-semibold text-[#6b7670]">
                            {pwStrength === 1 ? 'Lemah' : pwStrength === 2 ? 'Cukup' : 'Kuat'}
                          </span>
                        </div>
                      )}
                      {id === 'pw-confirm' && pwConfirm && pwConfirm !== pwNew && (
                        <p className="mt-1.5 text-[12px] font-medium text-rose-600">Kata sandi belum sama.</p>
                      )}
                    </div>
                  ))}
                  <button onClick={handleChangePassword} disabled={savingPw || !pwCurrent || !pwNew || pwNew !== pwConfirm} className={primaryBtn}>
                    {savingPw && <Loader2 className="h-4 w-4 animate-spin" />}
                    Simpan kata sandi baru
                  </button>
                </div>
              </div>
            </div>
          </Section>

          <Section title="Tampilan" icon={Smartphone}>
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-[14px] font-semibold text-[#0e2a20]">Navigasi bawah</p>
                <p className="mt-0.5 text-[12.5px] text-[#6b7670]">Tampilkan bilah navigasi di bagian bawah layar HP.</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={showBottomNav}
                aria-label="Navigasi bawah"
                onClick={toggleNav}
                disabled={togglingNav}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50 ${showBottomNav ? 'bg-[#0e2a20]' : 'bg-[#d5dbd8]'}`}
              >
                <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${showBottomNav ? 'translate-x-6' : 'translate-x-1'}`} />
              </button>
            </div>
          </Section>

          <form action={signOut} className="lg:hidden">
            <button className="flex h-12 w-full items-center justify-center gap-2 rounded-full border border-rose-200 bg-white text-[14.5px] font-bold text-rose-600 transition hover:bg-rose-50 active:scale-[0.99]">
              <LogOut className="h-4 w-4" /> Keluar dari akun
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
