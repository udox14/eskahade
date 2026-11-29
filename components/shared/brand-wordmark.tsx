import Image from 'next/image'
// Outfit is loaded via the Google Fonts <link> in app/layout.tsx (next/font/google
// fails to fetch in the webpack CI build).
const WORDMARK_FONT = { fontFamily: '"Outfit", "Plus Jakarta Sans", Arial, sans-serif' }

/**
 * Logo + wordmark.
 * variant="pesantren" (default): "PONDOK PESANTREN / SUKAHIDENG" — public pages.
 * variant="app": "ESKAHADE" — inside the staff dashboard.
 * tone="light" (default) for dark/photo backgrounds, "dark" for light ones.
 */
export function BrandWordmark({ tone = 'light', variant = 'pesantren' }: { tone?: 'light' | 'dark'; variant?: 'pesantren' | 'app' }) {
  const dark = tone === 'dark'
  return (
    <span className="flex items-center gap-2.5">
      <Image
        src="/logo.png"
        alt=""
        width={36}
        height={36}
        className={`${variant === 'app' ? 'h-8 w-8' : 'h-9 w-9'} object-contain ${dark ? '' : 'drop-shadow-[0_1px_4px_rgba(0,0,0,0.4)]'}`}
        priority
      />
      {variant === 'app' ? (
        <span style={WORDMARK_FONT} className={`text-[16px] font-bold leading-none tracking-[0.08em] ${dark ? 'text-[#0e2a20]' : 'text-white'}`}>
          ESKAHADE
        </span>
      ) : (
      /* Two lines, same height as the logo, flush on both edges. Negative right
         margins cancel the trailing letter-spacing so the edges line up. */
      <span style={WORDMARK_FONT} className={`flex h-9 flex-col justify-between py-[4px] uppercase ${dark ? 'text-[#0e2a20]' : 'text-white'}`}>
        <span className={`-mr-[0.2em] block text-[8.5px] font-medium leading-none tracking-[0.2em] [text-align-last:justify] ${dark ? 'text-[#0e2a20]/70' : 'text-white/80'}`}>Pondok Pesantren</span>
        <span className="-mr-[0.06em] block text-[16px] font-bold leading-[0.72] tracking-[0.06em]">Sukahideng</span>
      </span>
      )}
    </span>
  )
}
