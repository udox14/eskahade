'use client'

import Image from 'next/image'
import { ArrowLeft } from 'lucide-react'
import { BrandWordmark } from './brand-wordmark'
import { TransitionLink, usePageTransition } from './page-transition'

export { authStyles } from './auth-styles'

/** Navigate away from a login page with the shared page transition. */
export const useAuthLeave = usePageTransition

/**
 * Shared layout for the public login pages: pesantren photo with the
 * wordmark and page title, and a white sheet holding the form.
 * Mobile: photo on top, sheet slides up below it. Desktop: split screen.
 */
export function AuthShell({
  title,
  subtitle,
  children,
  switchPrompt,
  switchHref,
  switchLabel,
}: {
  title: string
  subtitle: string
  children: React.ReactNode
  switchPrompt: string
  switchHref: string
  switchLabel: string
}) {
  return (
    <div
      style={{ fontFamily: '"Plus Jakarta Sans", Arial, sans-serif' }}
      className="min-h-[100dvh] w-full overflow-x-hidden bg-white text-[#14211b] lg:grid lg:grid-cols-2"
    >
      {/* Photo */}
      <section className="relative h-[38dvh] min-h-[260px] overflow-hidden bg-[#0b1f18] text-white lg:sticky lg:top-0 lg:h-[100dvh]">
        <div className="absolute inset-0 [view-transition-name:auth-photo]">
          <Image
            src="/dashboard-hero-default.webp"
            alt="Suasana Pondok Pesantren Sukahideng"
            fill
            priority
            sizes="(min-width: 1024px) 50vw, 100vw"
            className="object-cover object-[62%_center]"
          />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-[#07160f] via-[#07160f]/55 to-[#07160f]/20" />
        </div>

        <div className="relative flex h-full flex-col px-6 pb-12 pt-[calc(1.25rem+var(--sat))] sm:px-10 lg:px-14 lg:pb-14 lg:pt-12">
          <div className="flex items-center justify-between">
            <TransitionLink href="/" aria-label="Kembali ke beranda" className="transition-opacity hover:opacity-80 [view-transition-name:auth-brand]">
              <BrandWordmark />
            </TransitionLink>
            <TransitionLink
              href="/"
              aria-label="Kembali ke beranda"
              className="[view-transition-name:auth-back] flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-white/10 backdrop-blur-md transition hover:bg-white/20"
            >
              <ArrowLeft className="h-4 w-4" />
            </TransitionLink>
          </div>

          <div className="mt-auto [view-transition-name:auth-title]">
            <h1 className="text-[30px] font-extrabold leading-tight tracking-[-0.02em] sm:text-[36px] lg:text-[48px]">{title}</h1>
            <p className="mt-1.5 max-w-sm text-[14px] leading-relaxed text-white/75 lg:text-[16px]">{subtitle}</p>
          </div>
        </div>
      </section>

      {/* Form sheet */}
      <section className="relative -mt-6 [view-transition-name:auth-sheet] flex min-h-[calc(62dvh+1.5rem)] flex-col rounded-t-[28px] bg-white px-6 pb-[max(1.5rem,var(--sab))] pt-8 sm:px-10 lg:mt-0 lg:min-h-[100dvh] lg:justify-center lg:rounded-none lg:px-16">
        <div className="mx-auto w-full max-w-sm">
          {children}

          <p className="mt-8 text-center text-[13px] text-[#6b7670]">
            {switchPrompt}{' '}
            <TransitionLink href={switchHref} replace className="font-bold text-[#0e2a20] underline-offset-4 hover:underline">
              {switchLabel}
            </TransitionLink>
          </p>
        </div>
      </section>
    </div>
  )
}

