// lib/cache/fitur-akses.ts
//
// Multi-role aware permission engine.
// Supports: multi-role checks + per-user grant/revoke overrides.

import { execute, query } from '@/lib/db'
import { rolesCanAccessFeature } from '@/lib/auth/role-access'

export interface FiturAkses {
  id: number
  group_name: string
  title: string
  href: string
  icon: string
  roles: string[]   // sudah di-parse dari JSON
  is_active: boolean
  urutan: number
  is_bottomnav: boolean
  bottomnav_urutan: number
}

// Raw row dari DB
interface FiturAksesRow {
  id: number
  group_name: string
  title: string
  href: string
  icon: string
  roles: string
  is_active: number
  urutan: number
  is_bottomnav: number
  bottomnav_urutan: number
}

let fiturSchemaReady = true

let memoryCache: { data: FiturAkses[]; timestamp: number } | null = null
const CACHE_TTL_MS = 5 * 60 * 1000 // 5 menit

export function invalidateFiturAksesCache(): void {
  memoryCache = null
}

function isReadOnlyTesterError(error: unknown): boolean {
  return error instanceof Error && error.message === 'Akun tester hanya boleh membaca data.'
}

async function ensureFiturAksesReady() {
  if (fiturSchemaReady) return

  await execute(`
    CREATE TABLE IF NOT EXISTS fitur_akses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_name TEXT NOT NULL,
      title TEXT NOT NULL,
      href TEXT NOT NULL UNIQUE,
      icon TEXT NOT NULL DEFAULT '',
      roles TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      urutan INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `)
  await execute('CREATE INDEX IF NOT EXISTS idx_fitur_akses_active ON fitur_akses(is_active)')
  await execute('CREATE INDEX IF NOT EXISTS idx_fitur_akses_href ON fitur_akses(href)')

  const columns = await query<{ name: string }>('PRAGMA table_info(fitur_akses)')
  if (!columns.some(col => col.name === 'is_bottomnav')) {
    await execute('ALTER TABLE fitur_akses ADD COLUMN is_bottomnav INTEGER NOT NULL DEFAULT 0')
  }
  if (!columns.some(col => col.name === 'bottomnav_urutan')) {
    await execute('ALTER TABLE fitur_akses ADD COLUMN bottomnav_urutan INTEGER NOT NULL DEFAULT 0')
  }

  await execute(`
    INSERT OR IGNORE INTO fitur_akses (group_name, title, href, icon, roles, is_active, urutan)
    VALUES
      ('_standalone', 'Dashboard', '/dashboard', 'LayoutDashboard', '["admin","keamanan","sekpen","dewan_santri","pengurus_asrama","wali_kelas","guru","bendahara","pimpinan"]', 1, 0),
      ('Monitoring Pimpinan', 'Ringkasan Pimpinan', '/dashboard/pimpinan', 'LayoutDashboard', '["pimpinan"]', 1, 0),
      ('Monitoring Pimpinan', 'Keuangan', '/dashboard/pimpinan/keuangan', 'Wallet', '["pimpinan"]', 1, 1),
      ('Monitoring Pimpinan', 'Absensi Santri', '/dashboard/pimpinan/absensi-santri', 'Users', '["pimpinan"]', 1, 2),
      ('Monitoring Pimpinan', 'Absensi Guru', '/dashboard/pimpinan/absensi-guru', 'School', '["pimpinan"]', 1, 3),
      ('Monitoring Pimpinan', 'Kesehatan', '/dashboard/pimpinan/kesehatan', 'Stethoscope', '["pimpinan"]', 1, 4),
      ('Monitoring Pimpinan', 'Asrama', '/dashboard/pimpinan/asrama', 'Home', '["pimpinan"]', 1, 5),
      ('Monitoring Pimpinan', 'Disiplin', '/dashboard/pimpinan/disiplin', 'ShieldAlert', '["pimpinan"]', 1, 6),
      ('Monitoring Pimpinan', 'Akademik', '/dashboard/pimpinan/akademik', 'BookOpen', '["pimpinan"]', 1, 7),
      ('Monitoring Pimpinan', 'PSB', '/dashboard/pimpinan/psb', 'UserPlus', '["pimpinan"]', 1, 9),
      ('Asrama', 'Kamar', '/dashboard/asrama/kamar', 'DoorOpen', '["admin","pengurus_asrama"]', 1, 5),
      ('Asrama', 'Perpindahan Kamar', '/dashboard/asrama/perpindahan-kamar', 'ArrowLeftRight', '["admin","pengurus_asrama"]', 1, 6),
      ('Asrama', 'Plotting Kamar Manual', '/dashboard/asrama/plotting-kamar-manual', 'DoorOpen', '["admin","pengurus_asrama"]', 1, 7),
      ('Nilai & Rapor', 'Nilai Harian', '/dashboard/guru/nilai-harian', 'BookOpen', '["admin","sekpen","akademik","guru"]', 1, 4),
      ('Nilai & Rapor', 'Absensi', '/dashboard/guru/absensi', 'CalendarCheck', '["admin","sekpen","akademik","guru"]', 1, 5),
      ('Nilai & Rapor', 'Hafalan', '/dashboard/guru/hafalan', 'ClipboardCheck', '["admin","sekpen","akademik","guru"]', 1, 6),
      ('EHB', 'Absensi Menghafal', '/dashboard/ehb/absensi-menghafal', 'BookMarked', '["admin","pengurus_asrama","keamanan"]', 1, 4),
      ('EHB', 'Rekap Menghafal', '/dashboard/ehb/absensi-menghafal/rekap', 'ClipboardList', '["admin","pengurus_asrama","keamanan"]', 1, 5),
      ('Keuangan Pusat', 'Keuangan Non-SPP (Histori)', '/dashboard/keuangan/non-spp', 'HandCoins', '["admin","bendahara"]', 1, 90),
      ('Keuangan Pusat', 'Setoran SPP Baru', '/dashboard/keuangan/setoran-spp-baru', 'Landmark', '["admin","bendahara"]', 1, 91),
      ('Keuangan Pusat', 'Operasional Unit', '/dashboard/keuangan/operasional', 'Wallet', '["admin","bendahara"]', 1, 92),
      ('Keuangan', 'Dashboard Keuangan', '/dashboard/keuangan', 'LayoutDashboard', '["admin","bendahara","pimpinan","admin_koperasi"]', 1, 0),
      ('Keuangan', 'Status Pembayaran', '/dashboard/keuangan/status-pembayaran', 'CreditCard', '["admin","bendahara","pimpinan","admin_koperasi"]', 1, 1),
      ('Keuangan', 'Penyaluran Dana', '/dashboard/keuangan/penyaluran', 'SendHorizontal', '["admin","bendahara","pimpinan","admin_koperasi","petugas_koperasi"]', 1, 2),
      ('Keuangan', 'Rekonsiliasi', '/dashboard/keuangan/rekonsiliasi', 'ArrowLeftRight', '["admin","bendahara","pimpinan","admin_koperasi"]', 1, 3),
      ('Keuangan', 'Kredensial & Kartu', '/dashboard/keuangan/kredensial', 'IdentificationCard', '["admin","bendahara","admin_koperasi","petugas_koperasi","pimpinan"]', 0, 4),
      ('Keuangan', 'Uang Jajan Santri', '/dashboard/keuangan/uang-jajan', 'Wallet', '["admin","bendahara","admin_koperasi","petugas_koperasi","pimpinan"]', 1, 5),
      ('Keuangan', 'Riwayat Transaksi', '/dashboard/keuangan/riwayat', 'ReceiptText', '["admin","bendahara","pimpinan","admin_koperasi"]', 1, 6),
      ('Keuangan', 'Laporan & Ekspor', '/dashboard/keuangan/laporan', 'FileSpreadsheet', '["admin","bendahara","pimpinan","admin_koperasi"]', 1, 7),
      ('Keuangan', 'Pengaturan Keuangan', '/dashboard/keuangan/tarif', 'Settings2', '["admin","bendahara","pimpinan","admin_koperasi"]', 1, 8),
      ('Operasional', 'Loket Kasir', '/dashboard/koperasi/loket', 'CashRegister', '["admin","bendahara","admin_koperasi","petugas_koperasi"]', 1, 1),
      ('Operasional', 'Pencairan Uang Jajan', '/dashboard/koperasi/pencairan-uang-jajan', 'HandCoins', '["admin","bendahara","admin_koperasi","petugas_koperasi"]', 1, 2),
      ('Operasional', 'Kas Bank', '/dashboard/koperasi/kas-bank', 'Landmark', '["admin","bendahara","admin_koperasi","petugas_koperasi","pimpinan"]', 1, 3),
      ('Keuangan', 'Verifikasi Transfer', '/dashboard/keuangan/verifikasi-transfer', 'ListChecks', '["admin","bendahara","admin_koperasi","petugas_koperasi"]', 1, 2),
      ('Master Data', 'Setup Tahun Ajaran', '/dashboard/setup-tahun-ajaran', 'ClipboardList', '["admin"]', 1, 2),
      ('Master Data', 'Pembagian Kitab Guru', '/dashboard/master/guru-kitab', 'BookOpen', '["admin"]', 1, 6),
      ('Master Data', 'Masa Santri Baru', '/dashboard/pengaturan/santri-baru', 'CalendarDays', '["admin"]', 1, 7),
      ('Master Data', 'Manajemen Fitur', '/dashboard/pengaturan/fitur-akses', 'ToggleRight', '["admin"]', 1, 8),
      ('Master Data', 'Tim & Kepengurusan', '/dashboard/pengaturan/kepanitiaan', 'Users', '["admin"]', 1, 9),
      ('Master Data', 'Master Hafalan', '/dashboard/master/hafalan', 'Database', '["admin"]', 1, 11),
      ('Akademik', 'Kalender Pendidikan', '/dashboard/akademik/kalender-pendidikan', 'CalendarDots', '["admin"]', 1, 10),
      ('UPK', 'Cetak', '/dashboard/akademik/upk/cetak', 'Printer', '["admin","sekpen","panitia_upk"]', 1, 8)
  `)

  fiturSchemaReady = true
}

// Ambil SEMUA fitur — di-cache in-memory (TTL 5 menit) untuk menghemat jutaan row reads D1
export async function getCachedFiturAkses(): Promise<FiturAkses[]> {
  const now = Date.now()
  if (memoryCache && (now - memoryCache.timestamp < CACHE_TTL_MS)) {
    return memoryCache.data
  }

  try {
    // Coba query dengan kolom bottomnav dulu (setelah migration 0016)
    // Kalau kolom belum ada, fallback ke query tanpa kolom bottomnav
    let rows: FiturAksesRow[] = []
    try {
      rows = await query<FiturAksesRow>(
        'SELECT id, group_name, title, href, icon, roles, is_active, urutan, is_bottomnav, bottomnav_urutan FROM fitur_akses ORDER BY group_name, urutan',
        []
      )
    } catch {
      // Kolom bottomnav belum ada (migration belum dijalankan) — fallback
      const fallbackRows = await query<Omit<FiturAksesRow, 'is_bottomnav' | 'bottomnav_urutan'>>(
        'SELECT id, group_name, title, href, icon, roles, is_active, urutan FROM fitur_akses ORDER BY group_name, urutan',
        []
      )
      rows = fallbackRows.map(r => ({ ...r, is_bottomnav: 0, bottomnav_urutan: 0 }))
    }
    const result = rows.map(r => ({
      ...r,
      roles: (() => {
        try { return JSON.parse(r.roles) as string[] } catch { return [] }
      })(),
      is_active: r.is_active === 1,
      is_bottomnav: r.is_bottomnav === 1,
    }))
    memoryCache = { data: result, timestamp: now }
    return result
  } catch (err: unknown) {
    console.error('[fitur-akses] getCachedFiturAkses ERROR:', err instanceof Error ? err.message : err)
    if (memoryCache?.data) return memoryCache.data
    return []
  }
}

// ── Per-user overrides ──────────────────────────────────────────
interface OverrideRow {
  fitur_id: number
  action: string // 'grant' | 'revoke'
}

async function getUserOverrides(userId: string): Promise<OverrideRow[]> {
  try {
    return await query<OverrideRow>(
      'SELECT fitur_id, action FROM user_fitur_override WHERE user_id = ?',
      [userId]
    )
  } catch {
    // Tabel belum ada (migration belum jalan) → kosong
    return []
  }
}

// ── Multi-role helpers ──────────────────────────────────────────

// Helper: filter fitur yang aktif DAN salah satu role user ada di dalamnya,
// PLUS apply per-user overrides (grant/revoke)
export async function getFiturForRoles(roles: string[], userId?: string): Promise<FiturAkses[]> {
  let all = await getCachedFiturAkses()
  const overrides = userId && !roles.includes('admin') && !roles.includes('tester') ? await getUserOverrides(userId) : []
  // Supervisi contains confidential interview results. Global tester/demo menu
  // bypasses must not make it available without an explicit per-user grant.
  if (!roles.includes('admin')) {
    const granted = new Set(overrides.filter(o => o.action === 'grant').map(o => o.fitur_id))
    all = all.filter(f => f.href !== '/dashboard/sekpen/supervisi' || (!roles.includes('tester') && granted.has(f.id)))
  }

  // Admin & akun demo: lihat SEMUA fitur aktif (akses penuh)
  if (roles.includes('admin') || roles.includes('demo')) {
    return all.filter(f => f.is_active)
  }

  // Tester: baca semua fitur aktif. Hak create/update/delete tetap diblokir
  // oleh CRUD guard dan pagar read-only di lib/db.
  if (roles.includes('tester')) {
    return all.filter(f => f.is_active)
  }

  const grantedIds = new Set(overrides.filter(o => o.action === 'grant').map(o => o.fitur_id))
  const revokedIds = new Set(overrides.filter(o => o.action === 'revoke').map(o => o.fitur_id))

  return all.filter(f => {
    if (!f.is_active) return false
    if (revokedIds.has(f.id)) return false              // revoked → blokir
    if (grantedIds.has(f.id)) return true                // granted → izinkan
    return rolesCanAccessFeature(f.roles, roles)         // cek role + jabatan struktural
  })
}

// Backward compat wrapper — single role
export async function getFiturForRole(role: string): Promise<FiturAkses[]> {
  return getFiturForRoles([role])
}

// Helper: cek apakah bottom nav diaktifkan secara global oleh admin
export async function getBottomNavGlobalEnabled(): Promise<boolean> {
  try {
    const rows = await query<{ value: string }>(
      "SELECT value FROM app_settings WHERE key = 'bottomnav_enabled'",
      []
    )
    return rows[0]?.value === '1'
  } catch {
    return true // default aktif kalau tabel belum ada
  }
}

// Helper: cek apakah suatu href boleh diakses user dengan multi-role + overrides
export async function canAccessHref(href: string, roles: string[], userId?: string): Promise<boolean> {
  const all = await getCachedFiturAkses()
  const fitur = all.find(f => f.href === href)
  if (!fitur) return false           // href tidak terdaftar → blokir
  if (!fitur.is_active) return false // fitur dinonaktifkan admin → blokir

  if (href === '/dashboard/sekpen/supervisi') {
    if (roles.includes('admin')) return true
    if (!userId || roles.includes('tester')) return false
    const grant = (await getUserOverrides(userId)).find(o => o.fitur_id === fitur.id)
    return grant?.action === 'grant'
  }

  // Cek per-user overrides
  if (userId) {
    const overrides = await getUserOverrides(userId)
    const override = overrides.find(o => o.fitur_id === fitur.id)
    if (override) {
      return override.action === 'grant' // grant → true, revoke → false
    }
  }

  if (roles.includes('tester')) return true

  // Cek role biasa (multi-role) + jabatan struktural
  return rolesCanAccessFeature(fitur.roles, roles)
}
