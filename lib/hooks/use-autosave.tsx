'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, CloudUpload, Loader2, TriangleAlert } from 'lucide-react'

export type AutosaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

interface Options<T> {
  /**
   * Kirim perubahan ke server. Menerima snapshot item pending (self-contained, tidak
   * bergantung pada state UI saat ini). Kembalikan true bila sukses; false / throw = gagal
   * dan akan dicoba lagi otomatis.
   */
  save: (items: T[]) => Promise<boolean>
  /** Jeda sejak perubahan terakhir sebelum dikirim (ms). */
  delay?: number
  /** Jeda ulang setelah gagal (ms). */
  retryDelay?: number
}

interface Entry<T> { version: number; value: T }

/**
 * Autosave berbatch dengan debounce.
 * - `mark(key, value)` mencatat perubahan terbaru untuk key tsb (key sama = ditimpa).
 * - Hanya satu request in-flight; perubahan yang masuk saat menyimpan dikirim di putaran berikutnya.
 * - Item yang diubah lagi saat in-flight tidak dihapus dari antrean saat sukses (cek versi).
 * - Gagal → tetap di antrean, retry otomatis; peringatan beforeunload selama masih ada yang belum tersimpan.
 * - Flush otomatis saat tab disembunyikan dan saat komponen unmount.
 */
export function useAutosave<T>({ save, delay = 1000, retryDelay = 4000 }: Options<T>) {
  const saveRef = useRef(save)
  saveRef.current = save

  const pendingRef = useRef(new Map<string, Entry<T>>())
  const versionRef = useRef(0)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const inFlightRef = useRef<Promise<void> | null>(null)
  const mountedRef = useRef(true)
  const [status, setStatus] = useState<AutosaveStatus>('idle')
  const [pendingCount, setPendingCount] = useState(0)

  const safeSet = useCallback(<S,>(fn: (v: S) => void, v: S) => { if (mountedRef.current) fn(v) }, [])

  const clearTimer = () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null }
  }

  const run = useCallback((): Promise<void> => {
    clearTimer()
    if (inFlightRef.current) return inFlightRef.current
    if (pendingRef.current.size === 0) return Promise.resolve()

    const snapshot = Array.from(pendingRef.current.entries())
    const task = (async () => {
      safeSet(setStatus, 'saving')
      let ok = false
      try {
        ok = await saveRef.current(snapshot.map(([, e]) => e.value))
      } catch (err) {
        console.error('[autosave] gagal:', err)
        ok = false
      }
      if (ok) {
        for (const [key, entry] of snapshot) {
          if (pendingRef.current.get(key)?.version === entry.version) pendingRef.current.delete(key)
        }
      }
      inFlightRef.current = null
      safeSet(setPendingCount, pendingRef.current.size)
      if (!ok) {
        safeSet(setStatus, 'error')
        if (mountedRef.current) timerRef.current = setTimeout(() => { void run() }, retryDelay)
      } else if (pendingRef.current.size > 0) {
        safeSet(setStatus, 'pending')
        if (mountedRef.current) timerRef.current = setTimeout(() => { void run() }, 0)
      } else {
        safeSet(setStatus, 'saved')
      }
    })()
    inFlightRef.current = task
    return task
  }, [retryDelay, safeSet])

  const mark = useCallback((key: string, value: T) => {
    pendingRef.current.set(key, { version: ++versionRef.current, value })
    setPendingCount(pendingRef.current.size)
    setStatus(s => (s === 'saving' ? s : 'pending'))
    clearTimer()
    // Saat request berjalan, jadwal berikutnya dibuat setelah selesai (lihat run()).
    if (!inFlightRef.current) timerRef.current = setTimeout(() => { void run() }, delay)
  }, [delay, run])

  /** Kirim sekarang dan tunggu (termasuk perubahan yang masuk saat menyimpan). */
  const flush = useCallback(async () => {
    for (let i = 0; i < 5; i++) {
      await run()
      if (pendingRef.current.size === 0 || !mountedRef.current) return
    }
  }, [run])

  /** Buang antrean tanpa menyimpan (mis. setelah data di-reload dari server). */
  const discard = useCallback(() => {
    clearTimer()
    pendingRef.current.clear()
    setPendingCount(0)
    setStatus('idle')
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const onHide = () => { if (document.visibilityState === 'hidden') void run() }
    const onUnload = (e: BeforeUnloadEvent) => {
      if (pendingRef.current.size > 0 || inFlightRef.current) {
        void run()
        e.preventDefault()
        e.returnValue = ''
      }
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    window.addEventListener('beforeunload', onUnload)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('beforeunload', onUnload)
      // Navigasi internal: kirim sisa antrean (fire-and-forget).
      void run()
      mountedRef.current = false
      clearTimer()
    }
  }, [run])

  return { mark, flush, discard, status, pendingCount }
}

/** Indikator kecil status simpan otomatis. */
export function AutosaveIndicator({
  status, pendingCount, onRetry, tone = 'light',
}: { status: AutosaveStatus; pendingCount: number; onRetry?: () => void; tone?: 'light' | 'dark' }) {
  const dark = tone === 'dark'
  const base = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold'
  if (status === 'saving') {
    return <span className={`${base} ${dark ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-600'}`} role="status"><Loader2 className="h-3.5 w-3.5 animate-spin" />Menyimpan…</span>
  }
  if (status === 'pending') {
    return <span className={`${base} ${dark ? 'bg-amber-400/20 text-amber-200' : 'bg-amber-50 text-amber-700'}`} role="status"><CloudUpload className="h-3.5 w-3.5" />Menyimpan otomatis…</span>
  }
  if (status === 'error') {
    return (
      <button type="button" onClick={onRetry} className={`${base} ${dark ? 'bg-red-500/30 text-red-100' : 'bg-red-50 text-red-700'} active:scale-95`} role="alert">
        <TriangleAlert className="h-3.5 w-3.5" />Gagal menyimpan ({pendingCount}) — ketuk untuk ulangi
      </button>
    )
  }
  if (status === 'saved') {
    return <span className={`${base} ${dark ? 'bg-green-500/25 text-green-200' : 'bg-green-50 text-green-700'}`} role="status"><CheckCircle2 className="h-3.5 w-3.5" />Tersimpan otomatis</span>
  }
  return <span className={`${base} ${dark ? 'bg-white/10 text-slate-300' : 'bg-slate-100 text-slate-500'}`}><CheckCircle2 className="h-3.5 w-3.5" />Simpan otomatis aktif</span>
}
