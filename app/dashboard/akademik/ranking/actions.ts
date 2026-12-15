'use server'

import { batch, execute, generateId, query, queryOne } from '@/lib/db'
import { getCachedTahunAjaranAktif } from '@/lib/cache/master'
import {
  getSession,
  hasAnyRole,
  isDemo,
  isDemoSandboxRequest,
  type SessionUser,
} from '@/lib/auth/session'
import { actorFromSession, logActivity } from '@/lib/activity-log'
import { revalidatePath } from 'next/cache'
import { hitungDanSimpanLeger } from '@/app/dashboard/akademik/leger/actions'
import { getPredikatNilai } from '@/lib/akademik/leger-utils'
import {
  computeKejuaraanImportDiff,
  isValidKejuaraanRank,
  type ExistingKejuaraanSlot,
  type ImportKejuaraanDiffResult,
  type ImportKejuaraanParsedItem,
  type KejuaraanRank,
  type KejuaraanRow,
  type KelasKejuaraanMeta,
  type SantriKejuaraanOption,
} from '@/lib/akademik/ranking-utils'

const BATCH_CHUNK = 80

async function chunkedBatch(statements: { sql: string; params?: unknown[] }[]) {
  for (let i = 0; i < statements.length; i += BATCH_CHUNK) {
    await batch(statements.slice(i, i + BATCH_CHUNK))
  }
}

async function requireKejuaraanRead(): Promise<SessionUser | null> {
  const session = await getSession()
  if (!session) return null
  if (hasAnyRole(session, ['admin', 'sekpen']) || isDemo(session)) return session
  return null
}

async function requireKejuaraanWrite(): Promise<SessionUser | null> {
  const session = await getSession()
  if (!session) return null
  if (hasAnyRole(session, ['admin', 'sekpen']) || isDemoSandboxRequest(session)) return session
  return null
}

type TahunAjaranSqlRow = {
  id: number
  nama: string
  is_active: number
}

type KelasRankingSqlRow = {
  id: string
  nama_kelas: string
  tahun_ajaran_id: number | null
  tahun_ajaran: string | null
  marhalah_nama: string | null
  marhalah_urutan: number | null
  wali_kelas: string | null
}

type RankingEntrySqlRow = {
  ranking_kelas: number
  jumlah_nilai: number | null
  rata_rata: number | null
  sumber: string | null
  riwayat_pendidikan_id: string
  kelas_id: string
  nama_lengkap: string | null
  nis: string | null
  asrama: string | null
  kamar: string | null
}

type SantriRankingSqlRow = {
  rp_id: string
  kelas_id: string
  nama_kelas: string | null
  id: string
  nama_lengkap: string | null
  nis: string | null
  asrama: string | null
  kamar: string | null
}

type ActiveRiwayatCheckRow = {
  id: string
  nama_lengkap: string | null
  nama_kelas: string | null
}

type ExistingSlotSqlRow = {
  kelas_id: string
  ranking_kelas: number
  riwayat_pendidikan_id: string
  nama_lengkap: string | null
  nis: string | null
}

type RecalcKelasSqlRow = {
  id: string
  nama_kelas: string
  marhalah_urutan: number | null
}

async function resolveTahunAjaran(
  tahunAjaranId?: number
): Promise<{ id: number; nama: string } | null> {
  if (tahunAjaranId != null && Number.isInteger(Number(tahunAjaranId)) && Number(tahunAjaranId) > 0) {
    const row = await queryOne<{ id: number; nama: string }>(
      'SELECT id, nama FROM tahun_ajaran WHERE id = ? LIMIT 1',
      [Number(tahunAjaranId)]
    )
    if (row) return { id: Number(row.id), nama: String(row.nama || '-') }
  }
  const aktif = await getCachedTahunAjaranAktif()
  if (aktif?.id != null) {
    return { id: Number(aktif.id), nama: String(aktif.nama || '-') }
  }
  const fallback = await queryOne<{ id: number; nama: string }>(
    'SELECT id, nama FROM tahun_ajaran ORDER BY is_active DESC, id DESC LIMIT 1'
  )
  return fallback ? { id: Number(fallback.id), nama: String(fallback.nama || '-') } : null
}

export async function getTahunAjaranListForRanking() {
  if (!(await requireKejuaraanRead())) return []
  return query<TahunAjaranSqlRow>('SELECT id, nama, is_active FROM tahun_ajaran ORDER BY id DESC')
}

export async function getJuaraUmum(
  semester: number,
  tahunAjaranId?: number
): Promise<{
  error?: string
  tahunAjaranId: number | null
  tahunAjaranNama: string
  rows: KejuaraanRow[]
}> {
  if (!(await requireKejuaraanRead())) {
    return {
      error: 'Akses ditolak. Modul Kejuaraan hanya untuk admin dan sekpen.',
      tahunAjaranId: null,
      tahunAjaranNama: '-',
      rows: [],
    }
  }

  const sem = Number(semester) === 2 ? 2 : 1
  const ta = await resolveTahunAjaran(tahunAjaranId)
  if (!ta) {
    return { tahunAjaranId: null, tahunAjaranNama: '-', rows: [] }
  }

  const [allKelas, rankingData] = await Promise.all([
    query<KelasRankingSqlRow>(
      `
      SELECT k.id, k.nama_kelas, k.tahun_ajaran_id,
             ta.nama AS tahun_ajaran,
             m.nama AS marhalah_nama, m.urutan AS marhalah_urutan,
             u.full_name AS wali_kelas
      FROM kelas k
      LEFT JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id
      LEFT JOIN marhalah m ON m.id = k.marhalah_id
      LEFT JOIN users u ON u.id = k.wali_kelas_id
      WHERE k.tahun_ajaran_id = ?
        AND (m.nama IS NULL OR LOWER(m.nama) != 'mutaqaddimah')
      `,
      [ta.id]
    ),
    query<RankingEntrySqlRow>(
      `
      SELECT r.ranking_kelas, r.jumlah_nilai, r.rata_rata, r.sumber,
             rp.id AS riwayat_pendidikan_id, rp.kelas_id,
             s.nama_lengkap, s.nis, s.asrama, s.kamar
      FROM ranking r
      JOIN riwayat_pendidikan rp ON rp.id = r.riwayat_pendidikan_id
      JOIN santri s ON s.id = rp.santri_id
      JOIN kelas k ON k.id = rp.kelas_id
      LEFT JOIN marhalah m ON m.id = k.marhalah_id
      WHERE r.semester = ?
        AND k.tahun_ajaran_id = ?
        AND (m.nama IS NULL OR LOWER(m.nama) != 'mutaqaddimah')
        AND r.ranking_kelas BETWEEN 1 AND 3
        AND rp.status_riwayat = 'aktif'
        AND s.status_global = 'aktif'
      ORDER BY CASE WHEN r.sumber = 'sekpen' THEN 0 ELSE 1 END, r.created_at DESC
      `,
      [sem, ta.id]
    ),
  ])

  const formattedKelas: KelasKejuaraanMeta[] = allKelas
    .map(k => ({
      kelas_id: String(k.id),
      kelas_nama: String(k.nama_kelas || '-'),
      tahun_ajaran_id: k.tahun_ajaran_id != null ? Number(k.tahun_ajaran_id) : null,
      tahun_ajaran: k.tahun_ajaran || ta.nama,
      marhalah_nama: k.marhalah_nama || '-',
      marhalah_urutan: k.marhalah_urutan != null ? Number(k.marhalah_urutan) : 999,
      wali_kelas: k.wali_kelas || '-',
    }))
    .sort((a, b) => {
      if (a.marhalah_urutan !== b.marhalah_urutan) return a.marhalah_urutan - b.marhalah_urutan
      return a.kelas_nama.localeCompare(b.kelas_nama, undefined, { numeric: true, sensitivity: 'base' })
    })

  const rows: KejuaraanRow[] = []
  for (const kelas of formattedKelas) {
    const ranksForClass = rankingData.filter(r => String(r.kelas_id) === kelas.kelas_id)

    for (const rankNum of [1, 2, 3] as KejuaraanRank[]) {
      const found = ranksForClass.find(r => Number(r.ranking_kelas) === rankNum)
      if (found) {
        rows.push({
          rank: rankNum,
          sumber: found.sumber === 'sekpen' ? 'sekpen' : 'guru',
          riwayat_pendidikan_id: String(found.riwayat_pendidikan_id),
          kelas_id: kelas.kelas_id,
          kelas_nama: kelas.kelas_nama,
          tahun_ajaran_id: kelas.tahun_ajaran_id,
          tahun_ajaran: kelas.tahun_ajaran,
          marhalah_nama: kelas.marhalah_nama,
          marhalah_urutan: kelas.marhalah_urutan,
          wali_kelas: kelas.wali_kelas,
          santri_nama: found.nama_lengkap || '',
          nis: found.nis || '',
          asrama: found.asrama || '',
          kamar: found.kamar || '',
          jumlah: found.jumlah_nilai != null ? Number(found.jumlah_nilai) : null,
          rata: found.rata_rata != null ? Number(found.rata_rata) : null,
        })
      } else {
        rows.push({
          rank: rankNum,
          sumber: null,
          riwayat_pendidikan_id: null,
          kelas_id: kelas.kelas_id,
          kelas_nama: kelas.kelas_nama,
          tahun_ajaran_id: kelas.tahun_ajaran_id,
          tahun_ajaran: kelas.tahun_ajaran,
          marhalah_nama: kelas.marhalah_nama,
          marhalah_urutan: kelas.marhalah_urutan,
          wali_kelas: kelas.wali_kelas,
          santri_nama: '',
          nis: '',
          asrama: '',
          kamar: '',
          jumlah: null,
          rata: null,
        })
      }
    }
  }

  return {
    tahunAjaranId: ta.id,
    tahunAjaranNama: ta.nama,
    rows,
  }
}

export async function getSantriByKelas(
  tahunAjaranId?: number
): Promise<Record<string, SantriKejuaraanOption[]>> {
  if (!(await requireKejuaraanRead())) return {}
  const ta = await resolveTahunAjaran(tahunAjaranId)
  if (!ta) return {}

  const rows = await query<SantriRankingSqlRow>(
    `
    SELECT rp.id AS rp_id, rp.kelas_id, k.nama_kelas,
           s.id, s.nama_lengkap, s.nis, s.asrama, s.kamar
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    JOIN kelas k ON k.id = rp.kelas_id
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    WHERE k.tahun_ajaran_id = ?
      AND (m.nama IS NULL OR LOWER(m.nama) != 'mutaqaddimah')
      AND rp.status_riwayat = 'aktif'
      AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap COLLATE NOCASE
    `,
    [ta.id]
  )

  const map: Record<string, SantriKejuaraanOption[]> = {}
  for (const r of rows) {
    const kelasId = String(r.kelas_id)
    if (!map[kelasId]) map[kelasId] = []
    map[kelasId].push({
      id: String(r.id),
      rp_id: String(r.rp_id),
      kelas_id: kelasId,
      kelas_nama: String(r.nama_kelas || '-'),
      nama: r.nama_lengkap || 'Tanpa Nama',
      nis: r.nis || '',
      asrama: r.asrama || '',
      kamar: r.kamar || '',
    })
  }
  return map
}

export type SaveKejuaraanRow = {
  kelas_id: string
  riwayat_pendidikan_id: string
  ranking_kelas: number
  jumlah: number | null
  rata: number | null
}

export async function saveKejuaraanRow(semester: number, row: SaveKejuaraanRow) {
  const session = await requireKejuaraanWrite()
  if (!session) return { error: 'Akses ditolak. Khusus admin dan sekpen.' }

  const sem = Number(semester)
  if (sem !== 1 && sem !== 2) return { error: 'Semester tidak valid.' }
  if (!row.kelas_id || !row.riwayat_pendidikan_id) {
    return { error: 'Kelas atau santri belum dipilih.' }
  }
  if (!isValidKejuaraanRank(row.ranking_kelas)) {
    return { error: 'Ranking juara harus 1, 2, atau 3.' }
  }
  if (row.jumlah !== null && (!Number.isFinite(row.jumlah) || row.jumlah < 0)) {
    return { error: 'Jumlah nilai tidak valid.' }
  }
  if (row.rata !== null && (!Number.isFinite(row.rata) || row.rata < 0)) {
    return { error: 'Nilai rata-rata tidak valid.' }
  }

  const target = await queryOne<ActiveRiwayatCheckRow>(
    `
    SELECT rp.id, s.nama_lengkap, k.nama_kelas
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    JOIN kelas k ON k.id = rp.kelas_id
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    WHERE rp.id = ?
      AND rp.kelas_id = ?
      AND rp.status_riwayat = 'aktif'
      AND s.status_global = 'aktif'
      AND (m.nama IS NULL OR LOWER(m.nama) != 'mutaqaddimah')
    LIMIT 1
    `,
    [row.riwayat_pendidikan_id, row.kelas_id]
  )
  if (!target) {
    return { error: 'Santri aktif tidak ditemukan pada kelas tersebut.' }
  }

  const predikat = row.rata !== null ? getPredikatNilai(row.rata) : null

  await batch([
    {
      // Lepas pemegang slot juara lama di kelas ini tanpa menghapus catatan_wali_kelas.
      sql: `
        UPDATE ranking
        SET ranking_kelas = 0, sumber = 'guru'
        WHERE semester = ?
          AND ranking_kelas = ?
          AND riwayat_pendidikan_id != ?
          AND riwayat_pendidikan_id IN (
            SELECT id FROM riwayat_pendidikan WHERE kelas_id = ?
          )
      `,
      params: [sem, row.ranking_kelas, row.riwayat_pendidikan_id, row.kelas_id],
    },
    {
      sql: `
        INSERT INTO ranking (id, riwayat_pendidikan_id, semester, jumlah_nilai, rata_rata, ranking_kelas, predikat, sumber)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'sekpen')
        ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET
          jumlah_nilai = excluded.jumlah_nilai,
          rata_rata = excluded.rata_rata,
          ranking_kelas = excluded.ranking_kelas,
          predikat = COALESCE(excluded.predikat, ranking.predikat),
          sumber = 'sekpen'
      `,
      params: [
        generateId(),
        row.riwayat_pendidikan_id,
        sem,
        row.jumlah,
        row.rata,
        row.ranking_kelas,
        predikat,
      ],
    },
  ])

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_ranking',
    action: 'update',
    fiturHref: '/dashboard/akademik/ranking',
    logKind: 'update',
    entityType: 'kejuaraan_row',
    entityId: `${row.kelas_id}:${sem}:${row.ranking_kelas}`,
    entityLabel: `${target.nama_kelas || row.kelas_id} Juara ${row.ranking_kelas}`,
    summary: `Menetapkan ${target.nama_lengkap || row.riwayat_pendidikan_id} sebagai Juara ${row.ranking_kelas} kelas ${target.nama_kelas || row.kelas_id}`,
    details: {
      semester: sem,
      kelas_id: row.kelas_id,
      ranking_kelas: row.ranking_kelas,
      riwayat_pendidikan_id: row.riwayat_pendidikan_id,
      jumlah: row.jumlah,
      rata: row.rata,
    },
  })

  revalidatePath('/dashboard/akademik/ranking')
  revalidatePath('/dashboard/laporan/rapor')
  return { success: true }
}

export async function clearKejuaraanSlot(
  semester: number,
  kelasId: string,
  rankingKelas: number
) {
  const session = await requireKejuaraanWrite()
  if (!session) return { error: 'Akses ditolak. Khusus admin dan sekpen.' }

  const sem = Number(semester)
  if (sem !== 1 && sem !== 2) return { error: 'Semester tidak valid.' }
  if (!kelasId || !isValidKejuaraanRank(rankingKelas)) {
    return { error: 'Parameter slot kejuaraan tidak valid.' }
  }

  await execute(
    `
    UPDATE ranking
    SET ranking_kelas = 0, sumber = 'guru'
    WHERE semester = ?
      AND ranking_kelas = ?
      AND riwayat_pendidikan_id IN (
        SELECT id FROM riwayat_pendidikan WHERE kelas_id = ?
      )
    `,
    [sem, rankingKelas, kelasId]
  )

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_ranking',
    action: 'update',
    fiturHref: '/dashboard/akademik/ranking',
    logKind: 'update',
    entityType: 'kejuaraan_slot_clear',
    entityId: `${kelasId}:${sem}:${rankingKelas}`,
    entityLabel: `Kosongkan slot Juara ${rankingKelas}`,
    summary: `Mengosongkan slot Juara ${rankingKelas} semester ${sem}`,
    details: { semester: sem, kelas_id: kelasId, ranking_kelas: rankingKelas },
  })

  revalidatePath('/dashboard/akademik/ranking')
  revalidatePath('/dashboard/laporan/rapor')
  return { success: true }
}

async function loadImportContextForTA(semester: number, tahunAjaranId?: number) {
  const ta = await resolveTahunAjaran(tahunAjaranId)
  if (!ta) return null

  const [kelasRows, santriRows, existingRows] = await Promise.all([
    query<{ id: string; nama_kelas: string }>(
      `
      SELECT k.id, k.nama_kelas
      FROM kelas k
      LEFT JOIN marhalah m ON m.id = k.marhalah_id
      WHERE k.tahun_ajaran_id = ?
        AND (m.nama IS NULL OR LOWER(m.nama) != 'mutaqaddimah')
      `,
      [ta.id]
    ),
    query<SantriRankingSqlRow>(
      `
      SELECT rp.id AS rp_id, rp.kelas_id, k.nama_kelas,
             s.id, s.nama_lengkap, s.nis, s.asrama, s.kamar
      FROM riwayat_pendidikan rp
      JOIN santri s ON s.id = rp.santri_id
      JOIN kelas k ON k.id = rp.kelas_id
      LEFT JOIN marhalah m ON m.id = k.marhalah_id
      WHERE k.tahun_ajaran_id = ?
        AND (m.nama IS NULL OR LOWER(m.nama) != 'mutaqaddimah')
        AND rp.status_riwayat = 'aktif'
        AND s.status_global = 'aktif'
      `,
      [ta.id]
    ),
    query<ExistingSlotSqlRow>(
      `
      SELECT rp.kelas_id, r.ranking_kelas, r.riwayat_pendidikan_id,
             s.nama_lengkap, s.nis
      FROM ranking r
      JOIN riwayat_pendidikan rp ON rp.id = r.riwayat_pendidikan_id
      JOIN santri s ON s.id = rp.santri_id
      JOIN kelas k ON k.id = rp.kelas_id
      LEFT JOIN marhalah m ON m.id = k.marhalah_id
      WHERE r.semester = ?
        AND k.tahun_ajaran_id = ?
        AND (m.nama IS NULL OR LOWER(m.nama) != 'mutaqaddimah')
        AND r.ranking_kelas BETWEEN 1 AND 3
        AND rp.status_riwayat = 'aktif'
        AND s.status_global = 'aktif'
      ORDER BY CASE WHEN r.sumber = 'sekpen' THEN 0 ELSE 1 END, r.created_at DESC
      `,
      [semester, ta.id]
    ),
  ])

  const existingSlots = new Map<string, ExistingKejuaraanSlot>()
  for (const row of existingRows) {
    const slotKey = `${row.kelas_id}:${row.ranking_kelas}`
    if (!existingSlots.has(slotKey)) {
      existingSlots.set(slotKey, {
        riwayat_id: String(row.riwayat_pendidikan_id),
        nama: row.nama_lengkap || '',
        nis: row.nis || '',
      })
    }
  }

  return {
    ta,
    kelasList: kelasRows.map(k => ({
      kelas_id: String(k.id),
      kelas_nama: String(k.nama_kelas || ''),
    })),
    santriList: santriRows.map(s => ({
      id: String(s.id),
      rp_id: String(s.rp_id),
      kelas_id: String(s.kelas_id),
      kelas_nama: String(s.nama_kelas || ''),
      nama: s.nama_lengkap || '',
      nis: s.nis || '',
      asrama: s.asrama || '',
      kamar: s.kamar || '',
    })),
    existingSlots,
  }
}

export async function previewImportKejuaraan(
  semester: number,
  tahunAjaranId: number | undefined,
  items: ImportKejuaraanParsedItem[]
): Promise<{
  error?: string
  success?: true
  tahunAjaranNama?: string
  diff?: ImportKejuaraanDiffResult
}> {
  if (!(await requireKejuaraanWrite())) {
    return { error: 'Akses ditolak. Khusus admin dan sekpen.' }
  }

  const sem = Number(semester) === 2 ? 2 : 1
  const ctx = await loadImportContextForTA(sem, tahunAjaranId)
  if (!ctx) return { error: 'Tahun ajaran tidak ditemukan.' }

  const diff = computeKejuaraanImportDiff({
    items,
    kelasList: ctx.kelasList,
    santriList: ctx.santriList,
    existingSlots: ctx.existingSlots,
  })

  return {
    success: true,
    tahunAjaranNama: ctx.ta.nama,
    diff,
  }
}

export async function importKejuaraan(
  semester: number,
  tahunAjaranId: number | undefined,
  items: ImportKejuaraanParsedItem[],
  options: { allowUpdate?: boolean } = {}
) {
  const session = await requireKejuaraanWrite()
  if (!session) return { error: 'Akses ditolak. Khusus admin dan sekpen.' }

  const sem = Number(semester) === 2 ? 2 : 1
  const ctx = await loadImportContextForTA(sem, tahunAjaranId)
  if (!ctx) return { error: 'Tahun ajaran tidak ditemukan.' }

  const diff = computeKejuaraanImportDiff({
    items,
    kelasList: ctx.kelasList,
    santriList: ctx.santriList,
    existingSlots: ctx.existingSlots,
  })

  if (diff.errors.length > 0) {
    return {
      error: `Ditemukan masalah pada file Excel:\n${diff.errors.slice(0, 5).join('\n')}`,
      errors: diff.errors,
    }
  }

  if (diff.updates.length > 0 && !options.allowUpdate) {
    return {
      needsConfirmation: true as const,
      diff,
    }
  }

  const actionable = [...diff.inserts, ...diff.updates]
  if (actionable.length === 0) {
    return {
      success: true as const,
      upsert: 0,
      inserted: 0,
      updated: 0,
      sama: diff.unchangedCount,
      kosong: diff.skippedEmptyCount,
      warnings: diff.warnings,
    }
  }

  const statements: { sql: string; params?: unknown[] }[] = []
  for (const item of actionable) {
    statements.push({
      sql: `
        UPDATE ranking
        SET ranking_kelas = 0, sumber = 'guru'
        WHERE semester = ?
          AND ranking_kelas = ?
          AND riwayat_pendidikan_id != ?
          AND riwayat_pendidikan_id IN (
            SELECT id FROM riwayat_pendidikan WHERE kelas_id = ?
          )
      `,
      params: [sem, item.ranking_kelas, item.new_riwayat_id, item.kelas_id],
    })
    statements.push({
      sql: `
        INSERT INTO ranking (id, riwayat_pendidikan_id, semester, jumlah_nilai, rata_rata, ranking_kelas, sumber)
        VALUES (?, ?, ?, NULL, NULL, ?, 'sekpen')
        ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET
          ranking_kelas = excluded.ranking_kelas,
          sumber = 'sekpen'
      `,
      params: [generateId(), item.new_riwayat_id, sem, item.ranking_kelas],
    })
  }

  await chunkedBatch(statements)

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_ranking',
    action: 'update',
    fiturHref: '/dashboard/akademik/ranking',
    logKind: 'update',
    entityType: 'kejuaraan_import',
    entityId: `${ctx.ta.id}:${sem}`,
    entityLabel: `Import kejuaraan TA ${ctx.ta.nama} semester ${sem}`,
    summary: `Import: ${diff.inserts.length} baru, ${diff.updates.length} update, ${diff.unchangedCount} sama, ${diff.skippedEmptyCount} kosong`,
    details: {
      tahun_ajaran_id: ctx.ta.id,
      semester: sem,
      inserted: diff.inserts.length,
      updated: diff.updates.length,
      unchanged: diff.unchangedCount,
      skipped_empty: diff.skippedEmptyCount,
    },
  })

  revalidatePath('/dashboard/akademik/ranking')
  revalidatePath('/dashboard/laporan/rapor')

  return {
    success: true as const,
    upsert: actionable.length,
    inserted: diff.inserts.length,
    updated: diff.updates.length,
    sama: diff.unchangedCount,
    kosong: diff.skippedEmptyCount,
    warnings: diff.warnings,
  }
}

export async function getRecalcKelasList(tahunAjaranId?: number) {
  if (!(await requireKejuaraanRead())) return []
  const ta = await resolveTahunAjaran(tahunAjaranId)
  if (!ta) return []

  const rows = await query<RecalcKelasSqlRow>(
    `
    SELECT k.id, k.nama_kelas,
           m.urutan AS marhalah_urutan
    FROM kelas k
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    WHERE k.tahun_ajaran_id = ?
      AND (m.nama IS NULL OR LOWER(m.nama) != 'mutaqaddimah')
    `,
    [ta.id]
  )

  return rows
    .map(r => ({
      id: String(r.id),
      nama: String(r.nama_kelas || '-'),
      urutan: r.marhalah_urutan != null ? Number(r.marhalah_urutan) : 999,
    }))
    .sort((a, b) =>
      a.urutan !== b.urutan
        ? a.urutan - b.urutan
        : a.nama.localeCompare(b.nama, undefined, { numeric: true, sensitivity: 'base' })
    )
}

export async function recalcKejuaraanKelas(semester: number, kelasId: string) {
  const session = await requireKejuaraanWrite()
  if (!session) return { error: 'Akses ditolak. Khusus admin dan sekpen.', santriDihitung: 0 }

  const sem = Number(semester) === 2 ? 2 : 1
  const r = await hitungDanSimpanLeger(kelasId, sem, { force: true, skipLog: true })
  if ('error' in r && r.error) {
    return { error: String(r.error), santriDihitung: 0 }
  }

  const santri = 'count' in r && typeof r.count === 'number' ? r.count : 0

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_ranking',
    action: 'update',
    fiturHref: '/dashboard/akademik/ranking',
    logKind: 'update',
    entityType: 'kejuaraan_recalc',
    entityId: `kelas:${kelasId}:${sem}`,
    entityLabel: `Hitung ulang kejuaraan semester ${sem}`,
    summary: `Hitung ulang 1 kelas dari nilai guru (${santri} santri)`,
    details: { semester: sem, kelas_id: kelasId, santri_dihitung: santri },
  })

  revalidatePath('/dashboard/akademik/ranking')
  revalidatePath('/dashboard/laporan/rapor')
  return { success: true as const, santriDihitung: santri }
}
