'use client'

import { useState } from 'react'
import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { login } from './actions'
import { useRouter } from 'next/navigation'
import { AuthShell, authStyles } from '@/components/shared/auth-shell'
import { BrandLoadingScene } from '@/components/shared/brand-loading-scene'

function StaffLoginForm() {
  const router = useRouter()
  const [entering, setEntering] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setIsSubmitting(true)
    try {
      const formData = new FormData(e.currentTarget)
      const result = await login(formData)
      if (result && 'error' in result && result.error) {
        setIsSubmitting(false)
        toast.error('Login Gagal', { description: result.error })
        return
      }
      setEntering(true)
      router.replace('/dashboard')
      router.refresh()
    } catch (err: unknown) {
      if (typeof err === 'object' && err !== null && 'digest' in err && typeof err.digest === 'string' && err.digest.startsWith('NEXT_REDIRECT')) return
      setIsSubmitting(false)
      toast.error('Login Gagal', { description: 'Tidak dapat terhubung ke server.' })
    }
  }

  return (
      <>
      <form method="post" onSubmit={handleLogin} className="space-y-5">
        <div>
          <label htmlFor="staff-login-email" className={authStyles.label}>Email</label>
          <input
            id="staff-login-email"
            name="email"
            type="email"
            required
            autoComplete="username"
            placeholder="nama@sukahideng.or.id"
            disabled={isSubmitting}
            className={authStyles.input}
          />
        </div>

        <div>
          <label htmlFor="staff-login-password" className={authStyles.label}>Kata sandi</label>
          <div className="relative">
            <input
              id="staff-login-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              placeholder="Masukkan kata sandi"
              disabled={isSubmitting}
              className={`${authStyles.input} pr-12`}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className={`${authStyles.eyeBtn} mt-[3px]`}
              aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
            >
              {showPassword ? <EyeOff aria-hidden className="h-[18px] w-[18px]" /> : <Eye aria-hidden className="h-[18px] w-[18px]" />}
            </button>
          </div>
          <a
            href="https://wa.me/6282218943383"
            target="_blank"
            rel="noopener noreferrer"
            className={`${authStyles.hint} mt-2 inline-block font-semibold text-[#0e2a20] underline-offset-4 hover:underline`}
          >
            Lupa kata sandi? Hubungi Admin IT
          </a>
        </div>

        <button type="submit" disabled={isSubmitting} className={authStyles.submit}>
          {isSubmitting ? <><Loader2 aria-hidden className="h-4 w-4 animate-spin" /> Memproses...</> : 'Masuk'}
        </button>
      </form>
      {entering ? <BrandLoadingScene text="Menyiapkan dashboard…" /> : null}
      </>
  )
}

export default function LoginForm() {
  return (
    <AuthShell
      title="Portal Pengurus"
      subtitle="Data santri, asrama, akademik, dan keuangan pesantren."
      switchPrompt="Wali santri?"
      switchHref="/portal-ortu/login"
      switchLabel="Masuk di sini"
    >
      <StaffLoginForm />
    </AuthShell>
  )
}
