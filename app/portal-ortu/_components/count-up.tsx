'use client'

import { useEffect, useRef, useState } from 'react'
import { formatRupiah } from '@/lib/portal/format'

/**
 * Animasi angka murni tampilan (nilai akhir tetap dari server).
 * Hanya berjalan sekali saat pertama tampil; perubahan berikutnya juga dihaluskan.
 * Menghormati prefers-reduced-motion.
 */
export function useCountUp(target: number, duration = 600): number {
  const [value, setValue] = useState(target)
  const fromRef = useRef(0)
  const first = useRef(true)

  useEffect(() => {
    if (!Number.isFinite(target) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const from = first.current ? 0 : fromRef.current
    first.current = false
    const start = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      const v = Math.round(from + (target - from) * eased)
      fromRef.current = v
      setValue(v)
      if (t < 1) raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])

  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  return reduce || !Number.isFinite(target) ? target : value
}

export function CountUpRupiah({ value, duration }: { value: number; duration?: number }) {
  const v = useCountUp(value, duration)
  return <>{formatRupiah(v)}</>
}
