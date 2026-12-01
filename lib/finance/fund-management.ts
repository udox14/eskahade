// lib/finance/fund-management.ts
// Modul Tata Kelola Pemisahan Pengelolaan Dana (Fund Management Separation)
// Membedakan Asal Transaksi (source: LEGACY vs NEW_FINANCE)
// dan Pengelola Dana (fund_management: PRE_KOPERASI vs KOPERASI)

import { queryOne, execute, now } from '@/lib/db'
import type { FinanceFundManagement, FinancePaymentSource } from '@/lib/finance/payment-types'

import { APP_SETTING_KOPERASI_EFFECTIVE_AT } from './billing-cutover'
export { APP_SETTING_KOPERASI_EFFECTIVE_AT } from './billing-cutover'

export const FUND_MANAGEMENT_LABELS: Record<FinanceFundManagement, string> = {
  PRE_KOPERASI: 'Pra-Koperasi',
  KOPERASI: 'Koperasi',
} as const

export const PAYMENT_SOURCE_LABELS: Record<FinancePaymentSource, string> = {
  LEGACY: 'Modul Lama',
  NEW_FINANCE: 'Sistem Baru',
} as const

/**
 * Mengambil timestamp efektif pengalihan pengelolaan dana ke Koperasi dari app_settings.
 * Jika NULL atau kosong, berarti sistem masih berada pada masa transisi pra-Koperasi.
 */
export async function getKoperasiEffectiveTimestamp(): Promise<string | null> {
  const row = await queryOne<{ value: string | null }>(
      `SELECT value FROM app_settings WHERE key = ? LIMIT 1`,
      [APP_SETTING_KOPERASI_EFFECTIVE_AT]
    )
    const val = row?.value?.trim()
    if(val && !Number.isFinite(Date.parse(val)))throw new Error('Konfigurasi tanggal Koperasi tidak valid.')
    return val ? val : null
}

export interface FundScope {
  /** true bila titik cutover sudah diset DAN sudah lewat. */
  cutoverActive: boolean
  effectiveAt: string | null
}

/**
 * Pra-Koperasi = uang yang diterima & dipegang Bendahara Pesantren (modul lama / sebelum cutover).
 * Data modul lama tersambung hanya untuk status bayar/tunggakan per santri; total penerimaannya
 * bukan urusan pengurus Koperasi dan tidak ditampilkan di statistik/laporan/riwayat sistem baru.
 */
export async function getFundScope(at = new Date()): Promise<FundScope> {
  const effectiveAt = await getKoperasiEffectiveTimestamp()
  if (!effectiveAt) return { cutoverActive: false, effectiveAt: null }
  return { cutoverActive: Date.parse(effectiveAt) <= at.getTime(), effectiveAt }
}

/**
 * Predikat SQL pembayaran yang boleh muncul di statistik/laporan/riwayat Sistem Keuangan Baru.
 * - Sebelum cutover: semua yang dicatat sistem baru; jembatan modul lama (source LEGACY) tidak.
 * - Setelah cutover: hanya dana Koperasi.
 * Status lunas/tunggakan per santri TIDAK memakai predikat ini (tetap menghitung data lama).
 */
export function koperasiVisiblePaymentSql(scope: FundScope, fundCol: string, sourceCol: string): string {
  return scope.cutoverActive ? `${fundCol} = 'KOPERASI'` : `COALESCE(${sourceCol}, 'NEW_FINANCE') <> 'LEGACY'`
}

/**
 * Mengatur atau memperbarui tanggal efektif pengalihan ke Koperasi.
 * Transaksi historis sebelum tanggal ini TETAP 'PRE_KOPERASI' (immutable).
 */
export async function setKoperasiEffectiveTimestamp(
  timestamp: string | null,
  userId?: string | null
): Promise<void> {
  const cleanVal = timestamp ? timestamp.trim() : ''
  await execute(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       updated_at = excluded.updated_at`,
    [APP_SETTING_KOPERASI_EFFECTIVE_AT, cleanVal, now()]
  )
}

/**
 * Menentukan klasifikasi pengelolaan dana ('PRE_KOPERASI' | 'KOPERASI') secara deterministik.
 *
 * Aturan Bisnis:
 * 1. Jika sumber adalah 'LEGACY', MAKA MUTLAK 'PRE_KOPERASI' (Historical & Immutable).
 * 2. Jika overrideFundManagement diberikan secara eksplisit, gunakan nilai tersebut.
 * 3. Jika effective timestamp Koperasi belum disetel (NULL / kosong), MAKA 'PRE_KOPERASI'.
 * 4. Jika tanggal bayar (paidAt) >= effective timestamp, MAKA 'KOPERASI'.
 * 5. Selain itu, MAKA 'PRE_KOPERASI'.
 */
export async function resolveFundManagement(
  paidAt: string,
  source?: FinancePaymentSource,
  overrideFundManagement?: FinanceFundManagement
): Promise<FinanceFundManagement> {
  if (overrideFundManagement) {
    return overrideFundManagement
  }

  // Aturan kaku: Seluruh pembayaran dari legacy bridge adalah PRE_KOPERASI
  if (source === 'LEGACY') {
    return 'PRE_KOPERASI'
  }

  const effectiveAt = await getKoperasiEffectiveTimestamp()
  if (!effectiveAt) {
    return 'PRE_KOPERASI'
  }

  return isAtOrAfterKoperasiCutover(paidAt, effectiveAt) ? 'KOPERASI' : 'PRE_KOPERASI'
}

/**
 * Bandingkan sebagai instant waktu, bukan teks: paid_at disimpan UTC ('...Z'),
 * sedangkan titik cutover disimpan dengan offset WIB ('+07:00'). Perbandingan
 * string menggeser cutover 7 jam dan melabeli pembayaran Koperasi sebagai Pra-Koperasi.
 * Timestamp tanpa zona ('YYYY-MM-DD HH:MM:SS') dianggap UTC, sesuai now() di lib/db.
 */
export function isAtOrAfterKoperasiCutover(paidAt: string, effectiveAt: string): boolean {
  const toInstant = (value: string) => {
    const v = value.trim()
    const hasZone = /(Z|[+-]\d{2}:?\d{2})$/i.test(v)
    const iso = v.length === 10 ? `${v}T00:00:00Z` : hasZone ? v.replace(' ', 'T') : `${v.replace(' ', 'T')}Z`
    return Date.parse(iso)
  }
  const paid = toInstant(paidAt)
  const effective = toInstant(effectiveAt)
  if (!Number.isFinite(effective)) throw new Error('Konfigurasi tanggal Koperasi tidak valid.')
  if (!Number.isFinite(paid)) throw new Error('Waktu pembayaran tidak valid untuk klasifikasi Koperasi.')
  return paid >= effective
}
