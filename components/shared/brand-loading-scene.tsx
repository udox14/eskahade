import { BrandWordmark } from '@/components/shared/brand-wordmark'

/**
 * Quiet full-screen loading: the wordmark fades in on white and a
 * hairline sweeps beneath it. No rings, glows or spinners.
 * Styles: `.brand-loading-*` in globals.css; honours prefers-reduced-motion.
 */
export function BrandLoadingScene({ text }: { text: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="brand-loading fixed inset-0 z-[100] flex flex-col items-center justify-center bg-white px-6 text-[#14211b]"
    >
      <div className="brand-loading-mark scale-110">
        <BrandWordmark tone="dark" />
      </div>
      <div className="mt-10 h-px w-40 overflow-hidden bg-[#0e2a20]/10">
        <span className="brand-loading-bar block h-full w-1/3 bg-[#0e2a20]" />
      </div>
      <p className="mt-4 text-[12px] tracking-[0.04em] text-[#6b7670]">{text}</p>
    </div>
  )
}
