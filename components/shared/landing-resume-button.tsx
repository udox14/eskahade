'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { BrandLoadingScene } from '@/components/shared/brand-loading-scene'

/**
 * "Buka Dashboard / Buka Portal Wali" button for an already signed-in visitor.
 * The destination is a dynamic page, so the wait is real: instead of freezing
 * the landing (a view transition would hold the old snapshot), we navigate
 * normally and cover the screen with a branded loading scene until the route
 * commits and this page unmounts.
 */
export function LandingResumeButton({
  href,
  label,
  loadingText,
  className,
}: {
  href: string
  label: string
  loadingText: string
  className: string
}) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  return (
    <>
      <button
        type="button"
        disabled={pending}
        onClick={() => startTransition(() => router.push(href))}
        className={className}
      >
        {label}
        <ArrowRight className="h-5 w-5 transition group-hover:translate-x-0.5" />
      </button>
      {pending ? <BrandLoadingScene text={loadingText} /> : null}
    </>
  )
}
