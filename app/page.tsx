import type { Metadata } from 'next'
import Image from 'next/image'
import { getSession } from '@/lib/auth/session'
import { getPortalSession } from '@/lib/portal/session'
import { ArrowRight } from 'lucide-react'
import { BrandWordmark } from '@/components/shared/brand-wordmark'
import { TransitionLink } from '@/components/shared/page-transition'
import { LandingResumeButton } from '@/components/shared/landing-resume-button'

export const metadata: Metadata = {
  title: 'ESKAHADE — Sistem Informasi Pondok Pesantren Sukahideng',
  description:
    'Sistem informasi Pondok Pesantren Sukahideng untuk data santri, asrama, akademik, keuangan, dan portal wali santri.',
}

export const dynamic = 'force-dynamic'

const primaryBtn =
  'group flex h-14 w-full items-center justify-center gap-2 rounded-full bg-white text-[15px] font-bold text-[#0e2a20] shadow-lg shadow-black/20 transition hover:bg-[#f1f5f2] active:scale-[0.99]'
const secondaryBtn =
  'flex h-14 w-full items-center justify-center rounded-full border border-white/30 bg-white/10 text-[15px] font-semibold text-white backdrop-blur-md transition hover:bg-white/20 active:scale-[0.99]'

export default async function LandingPage() {
  // Public page: a database outage must not take the landing page down.
  const staffSession = await getSession().catch(() => null)
  const portalSession = await getPortalSession()

  const year = new Date().getFullYear()

  const resume = staffSession
    ? { href: '/dashboard', label: 'Buka Dashboard', who: staffSession.full_name?.trim() || 'Pengurus' }
    : portalSession
    ? { href: '/portal-ortu', label: 'Buka Portal Wali', who: portalSession.nama.trim() }
    : null

  return (
    <div
      style={{ fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }}
      className="relative h-[100dvh] w-full overflow-hidden bg-[#0b1f18] text-white"
    >
      {/* Photo (shared with the login pages' page transition) */}
      <div className="absolute inset-0 [view-transition-name:auth-photo]">
        <Image
          src="/dashboard-hero-default.webp"
          alt="Suasana Pondok Pesantren Sukahideng"
          fill
          priority
          sizes="100vw"
          className="object-cover object-[62%_center]"
        />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#07160f] via-[#07160f]/60 to-[#07160f]/10 lg:via-[#07160f]/20 lg:to-[#07160f]/10" />
        <div aria-hidden className="absolute inset-0 hidden bg-gradient-to-r from-[#07160f]/80 via-transparent to-transparent lg:block" />
      </div>

      {/* Content */}
      <div className="relative mx-auto flex h-full w-full max-w-6xl flex-col px-6 pb-[max(1.75rem,var(--sab))] pt-[calc(1.25rem+var(--sat))] sm:px-10 lg:px-14 lg:pb-12 lg:pt-12">
        <header className="w-fit [view-transition-name:auth-brand]">
          <BrandWordmark />
        </header>

        <main className="mt-auto w-full max-w-md lg:my-auto lg:max-w-lg">
          <div className="[view-transition-name:auth-title] [container-type:inline-size]">
          {resume ? (
            <p className="text-[15px] font-medium text-white/75">Assalamu&apos;alaikum{staffSession ? ',' : ', orang tua'}</p>
          ) : null}
          <h1
            style={{ '--n': Math.max((resume ? resume.who : 'ESKAHADE').length, 8) } as React.CSSProperties}
            className="whitespace-nowrap font-extrabold leading-[1.02] tracking-[-0.03em] [--fs:44px] [font-size:min(var(--fs),calc(100cqw/(var(--n)*0.56)))] sm:[--fs:56px]"
          >
            {resume ? resume.who : 'ESKAHADE'}
          </h1>
          <p className="mt-3 text-[15px] leading-relaxed text-white/75 sm:text-base">
            {resume
              ? 'Anda sudah masuk. Lanjutkan ke halaman Anda.'
              : 'Sistem informasi santri, asrama, akademik, dan keuangan pesantren.'}
          </p>
          </div>

          <div className="mt-8 flex flex-col gap-3 [view-transition-name:landing-actions]">
            {resume ? (
              <LandingResumeButton
                href={resume.href}
                label={resume.label}
                loadingText={staffSession ? 'Menyiapkan dashboard…' : 'Membuka portal wali…'}
                className={primaryBtn}
              />
            ) : (
              <>
                <TransitionLink href="/portal-ortu/login" className={primaryBtn}>
                  Masuk sebagai Wali Santri
                  <ArrowRight className="h-5 w-5 transition group-hover:translate-x-0.5" />
                </TransitionLink>
                <TransitionLink href="/login" className={secondaryBtn}>
                  Masuk sebagai Pengurus
                </TransitionLink>
              </>
            )}
          </div>
        </main>

        <footer className="mt-8 text-[12px] text-white/45 lg:mt-0">
          © {year} Pondok Pesantren Sukahideng · Tasikmalaya
        </footer>
      </div>
    </div>
  )
}
