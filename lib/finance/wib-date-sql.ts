// Filter tanggal keuangan berbasis hari/bulan WIB.
//
// Kolom waktu keuangan tersimpan dalam beberapa format sekaligus:
//   - sistem baru (now()):           '2026-12-01T03:00:00.000Z'   (UTC, ISO)
//   - datetime('now') SQLite:        '2026-12-01 03:00:00'         (UTC, spasi)
//   - jembatan modul lama:           '2026-11-17 12:00:00'
//   - tanggal saja:                  '2026-12-01'
// Membandingkannya sebagai teks salah: 'T' > ' ' sehingga transaksi pada tanggal akhir
// hilang, dan batas hari jatuh pada 00:00 UTC (07:00 WIB). Fungsi SQLite date()/strftime()
// membaca semua format di atas (termasuk sufiks Z/+07:00) lalu digeser ke WIB.

import { billingClock } from './billing-periods'

const WIB = `'+7 hours'`
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MONTH_RE = /^\d{4}-\d{2}$/
const YEAR_RE = /^\d{4}$/

/** Ekspresi SQL tanggal WIB 'YYYY-MM-DD' dari sebuah kolom/ekspresi waktu. */
export const wibDateSql = (col: string) => `date(${col}, ${WIB})`
/** Ekspresi SQL bulan WIB 'YYYY-MM'. */
export const wibMonthSql = (col: string) => `strftime('%Y-%m', ${col}, ${WIB})`
/** Ekspresi SQL tahun WIB 'YYYY'. */
export const wibYearSql = (col: string) => `strftime('%Y', ${col}, ${WIB})`

/** Tanggal & bulan WIB saat ini (Worker berjalan di UTC). */
export function wibToday(at = new Date()) {
  const { date, monthly } = billingClock(at)
  return { date, month: monthly }
}

/**
 * Kondisi rentang tanggal WIB inklusif. startDate/endDate = 'YYYY-MM-DD' (input form).
 * Nilai yang bukan tanggal valid menghasilkan hasil kosong (fail closed), bukan perbandingan teks.
 */
export function pushWibDateRange(
  conditions: string[],
  params: unknown[],
  col: string,
  startDate?: string | null,
  endDate?: string | null
) {
  const start = startDate?.trim()
  const end = endDate?.trim()
  if (start) {
    if (!DATE_RE.test(start)) conditions.push('1 = 0')
    else { conditions.push(`${wibDateSql(col)} >= ?`); params.push(start) }
  }
  if (end) {
    if (!DATE_RE.test(end)) conditions.push('1 = 0')
    else { conditions.push(`${wibDateSql(col)} <= ?`); params.push(end) }
  }
}

/** Kondisi periode WIB: 'YYYY-MM-DD', 'YYYY-MM', atau 'YYYY'. Format lain = hasil kosong. */
export function pushWibPeriod(conditions: string[], params: unknown[], col: string, period?: string | null) {
  const p = period?.trim()
  if (!p) return
  if (DATE_RE.test(p)) conditions.push(`${wibDateSql(col)} = ?`)
  else if (MONTH_RE.test(p)) conditions.push(`${wibMonthSql(col)} = ?`)
  else if (YEAR_RE.test(p)) conditions.push(`${wibYearSql(col)} = ?`)
  else { conditions.push('1 = 0'); return }
  params.push(p)
}

/** Versi ekspresi tunggal dari pushWibPeriod: '1 = 1' bila periode kosong. */
export function wibPeriodClause(col: string, period?: string | null): { sql: string; params: unknown[] } {
  const conditions: string[] = []
  const params: unknown[] = []
  pushWibPeriod(conditions, params, col, period)
  return { sql: conditions[0] ?? '1 = 1', params }
}
