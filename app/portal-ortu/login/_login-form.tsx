'use client'

import { useState } from 'react'
import { CircleNotch, Eye, EyeSlash } from '@phosphor-icons/react'
import { useRouter } from 'next/navigation'
import { authStyles } from '@/components/shared/auth-shell'
import { BrandLoadingScene } from '@/components/shared/brand-loading-scene'

export function LoginForm() {
  const router = useRouter()
  const [entering, setEntering] = useState(false)
  const [nis, setNis] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (loading) return
    setError('')
    setLoading(true)
    try {
      const res = await fetch('/api/portal-ortu/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nis: nis.trim(), password: password.trim() }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) { setError(data?.error || 'NIS atau password salah.'); setLoading(false); return }
      setEntering(true)
      router.replace(data.mustChangePassword ? '/portal-ortu/akun?wajib=1' : '/portal-ortu/beranda')
      router.refresh()
    } catch { setError('Gagal terhubung ke server. Coba lagi.'); setLoading(false) }
  }

  return (
    <>
    <form method="post" onSubmit={handleSubmit} className="space-y-5">
      <div>
        <label htmlFor="portal-login-nis" className={authStyles.label}>NIS santri</label>
        <input
          id="portal-login-nis"
          inputMode="numeric"
          autoComplete="username"
          value={nis}
          onChange={e => setNis(e.target.value.replace(/\s/g, ''))}
          placeholder="Contoh: 20240123"
          disabled={loading}
          className={authStyles.input}
          required
        />
      </div>

      <div>
        <label htmlFor="portal-login-password" className={authStyles.label}>Kata sandi</label>
        <div className="relative">
          <input
            id="portal-login-password"
            type={showPassword ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            placeholder="Masukkan kata sandi"
            disabled={loading}
            className={`${authStyles.input} pr-12`}
            required
          />
          <button
            type="button"
            onClick={() => setShowPassword(v => !v)}
            className={`${authStyles.eyeBtn} mt-[3px]`}
            aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
          >
            {showPassword ? <EyeSlash aria-hidden className="h-[18px] w-[18px]" /> : <Eye aria-hidden className="h-[18px] w-[18px]" />}
          </button>
        </div>
        <p className={`${authStyles.hint} mt-2`}>
          Lupa kata sandi? Hubungi pengurus asrama santri.
        </p>
      </div>

      {error && (
        <p key={error} role="alert" className="portal-shake rounded-xl bg-rose-50 px-4 py-3 text-[13px] font-medium text-rose-800">
          {error}
        </p>
      )}

      <button type="submit" disabled={loading} className={authStyles.submit}>
        {loading ? <><CircleNotch aria-hidden className="h-4 w-4 animate-spin" /> Memeriksa...</> : 'Masuk'}
      </button>
    </form>
    {entering ? <BrandLoadingScene text="Membuka portal wali…" /> : null}
    </>
  )
}
