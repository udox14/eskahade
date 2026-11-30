'use server'

import { getCachedMarhalahList, getCachedTahunAjaranList } from '@/lib/cache/master'
import {
  hitungGuruOptionsForRekap,
  hitungRekapDetailGuru,
  hitungRekapKinerjaGuru,
  rentangEfektifRekapGuru,
} from '@/lib/akademik/rekap-guru'
import { batch, query } from '@/lib/db'
import { getSession, hasAnyRole } from '@/lib/auth/session'
import { actorFromSession, logActivity } from '@/lib/activity-log'


export async function getMarhalahList() {
  return getCachedMarhalahList()
}

export async function getTahunAjaranList() {
  return getCachedTahunAjaranList()
}

export async function getGuruOptionsForRekap(
  marhalahId: string = '',
  tahunAjaranId: string = '',
  startDate: string = '',
  endDate: string = ''
) {
  return hitungGuruOptionsForRekap(marhalahId, tahunAjaranId, startDate, endDate)
}

/**
 * Rentang yang benar-benar dihitung. "Hari ini" ditentukan di server memakai
 * WIB, bukan jam browser, supaya angka yang tampil sama untuk semua pemakai.
 */
export async function getRentangEfektif(startDate: string, endDate: string) {
  return rentangEfektifRekapGuru(startDate, endDate)
}

export async function getRekapKinerjaGuru(
  startDate: string,
  endDate: string,
  marhalahId: string,
  badalAsHadir: boolean,
  tahunAjaranId: string = ''
) {
  return hitungRekapKinerjaGuru(startDate, endDate, marhalahId, badalAsHadir, tahunAjaranId)
}

export async function getRekapDetailGuru(
  startDate: string,
  endDate: string,
  guruId: string,
  marhalahId: string,
  badalAsHadir: boolean,
  tahunAjaranId: string = ''
) {
  return hitungRekapDetailGuru(startDate, endDate, guruId, marhalahId, badalAsHadir, tahunAjaranId)
}

// ─── TANDA TANGAN SURAT KEHADIRAN PENGAJAR ──────────────────────────────────
// Disimpan di app_settings (pola sama dengan TTD pimpinan rapor).

type SuratKehadiranTtd = { url: string; x: number; y: number; w: number; nama: string }

const SURAT_TTD_NAMA_DEFAULT = 'Dr. KH. Aam Abdussalam, M.Pd.'
const SURAT_TTD_KEYS = {
  url: 'surat_kehadiran_guru_ttd_url',
  x: 'surat_kehadiran_guru_ttd_x',
  y: 'surat_kehadiran_guru_ttd_y',
  w: 'surat_kehadiran_guru_ttd_w',
  nama: 'surat_kehadiran_guru_ttd_nama',
} as const

export async function getSuratKehadiranTtd(): Promise<SuratKehadiranTtd> {
  const session = await getSession()
  if (!session) return { url: '', x: 0, y: 0, w: 100, nama: SURAT_TTD_NAMA_DEFAULT }
  const rows = await query<{ key: string; value: string }>(
    `SELECT key, value FROM app_settings WHERE key IN (?, ?, ?, ?, ?)`,
    Object.values(SURAT_TTD_KEYS)
  )
  const map = new Map<string, string>(rows.map(r => [r.key, r.value]))
  return {
    url: map.get(SURAT_TTD_KEYS.url) || '',
    x: Number(map.get(SURAT_TTD_KEYS.x) ?? 0) || 0,
    y: Number(map.get(SURAT_TTD_KEYS.y) ?? 0) || 0,
    w: Number(map.get(SURAT_TTD_KEYS.w) ?? 100) || 100,
    nama: map.get(SURAT_TTD_KEYS.nama) || SURAT_TTD_NAMA_DEFAULT,
  }
}

export async function saveSuratKehadiranTtd(s: SuratKehadiranTtd) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!hasAnyRole(session, ['admin', 'sekpen', 'akademik'])) {
    return { error: 'Anda tidak punya akses mengatur tanda tangan surat.' }
  }
  const url = String(s.url ?? '').trim()
  const x = Math.trunc(Number(s.x) || 0)
  const y = Math.trunc(Number(s.y) || 0)
  const w = Math.max(20, Math.min(400, Math.trunc(Number(s.w) || 100)))
  const nama = String(s.nama ?? '').trim() || SURAT_TTD_NAMA_DEFAULT

  await batch(([
    [SURAT_TTD_KEYS.url, url],
    [SURAT_TTD_KEYS.x, String(x)],
    [SURAT_TTD_KEYS.y, String(y)],
    [SURAT_TTD_KEYS.w, String(w)],
    [SURAT_TTD_KEYS.nama, nama],
  ] as const).map(([key, value]) => ({
    sql: `INSERT INTO app_settings (key, value, updated_at)
          VALUES (?, ?, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    params: [key, value],
  })))

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_absensi_guru',
    action: 'update',
    fiturHref: '/dashboard/akademik/absensi-guru/rekap',
    logKind: 'update',
    entityType: 'surat_kehadiran_guru_ttd',
    entityId: 'global',
    entityLabel: 'TTD Surat Kehadiran Pengajar',
    summary: 'Mengatur tanda tangan surat kehadiran pengajar',
    details: { url, x, y, w, nama },
  })

  return { success: true, data: { url, x, y, w, nama } }
}

/**
 * Rincian per guru untuk lampiran surat kehadiran. Diproses berurutan supaya
 * beban D1 tetap ringan saat mencetak banyak surat sekaligus.
 */
export async function getRekapDetailGuruBatch(
  startDate: string,
  endDate: string,
  guruIds: string[],
  marhalahId: string,
  badalAsHadir: boolean,
  tahunAjaranId: string = ''
) {
  const session = await getSession()
  if (!session) return {}
  const ids = Array.from(new Set((guruIds || []).map(String))).slice(0, 150)
  const out: Record<string, Awaited<ReturnType<typeof hitungRekapDetailGuru>>> = {}
  for (const id of ids) {
    out[id] = await hitungRekapDetailGuru(startDate, endDate, id, marhalahId, badalAsHadir, tahunAjaranId)
  }
  return out
}
