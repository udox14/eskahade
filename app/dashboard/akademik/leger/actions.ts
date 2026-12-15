'use server'

import { query, queryOne, execute, batch, generateId } from '@/lib/db'
import { getCachedTahunAjaranAktif } from '@/lib/cache/master'
import { getSession } from '@/lib/auth/session'
import { getOwnKelasIds } from '@/lib/akademik/guru-access'
import { actorFromSession, logActivity } from '@/lib/activity-log'
import { revalidatePath } from 'next/cache'
import { ensureGuruKitabSchema } from '@/lib/akademik/guru-kitab'
import {
  KEPRIBADIAN_FIELDS,
  codeToKepribadianScore,
  scoreToKepribadianCode,
  type KepribadianCode,
} from '@/lib/akademik/kepribadian'
import {
  computeExcelImportDiff,
  getPredikatNilai,
  hitungRingkasanSiswa,
  normalizeNilaiInput,
  type ExistingAkhlakCodes,
  type LegerKelasMeta,
  type LegerKitabCol,
  type LegerSiswaRow,
} from '@/lib/akademik/leger-utils'

type TahunAjaranSqlRow = {
  id: number
  nama: string
  is_active: number
}

type KelasMetaSqlRow = {
  id: string
  nama_kelas: string | null
  marhalah_id: number | null
  tahun_ajaran_id: number | null
  marhalah_nama: string | null
  tahun_ajaran_nama: string | null
  wali_kelas_nama: string | null
}

type NilaiAkademikSqlRow = {
  riwayat_pendidikan_id: string
  kitab_id: number | null
  mapel_id: number | null
  nilai: number
}

type KelasListSqlRow = {
  id: string
  nama_kelas: string
  marhalah_nama: string
  tahun_ajaran_nama: string
  wali_kelas_nama: string
}

type KitabPeganganSqlRow = {
  sesi: string
  hari_index: number | null
  guru_id: number
  guru_nama: string | null
  kitab_id: number
  kitab_nama: string | null
}

type LegerSantriSqlRow = {
  id: string
  santri_id: string
  nama_lengkap: string | null
  nis: string | null
  jumlah_nilai: number | null
  rata_rata: number | null
  ranking_kelas: number | null
  predikat: string | null
}

type PerKitabSqlRow = {
  riwayat_id: string
  nis: string | null
  nama_lengkap: string | null
  nilai: number | null
}

type KepribadianSqlRow = {
  riwayat_id: string
  nis: string | null
  nama_lengkap: string | null
  kedisiplinan: number | null
  kebersihan: number | null
  kesopanan: number | null
  ibadah: number | null
  kemandirian: number | null
}

type KepribadianInputRow = {
  riwayat_id: string
  kedisiplinan: string
  kebersihan: string
  kesopanan: string
  ibadah: string
  kemandirian: string
}

type CatatanSqlRow = {
  riwayat_id: string
  nis: string | null
  nama_lengkap: string | null
  catatan_wali_kelas: string | null
}

type SantriKelasSqlRow = {
  id: string
  nis: string | null
  nama_lengkap: string | null
}

type AkhlakSqlRow = {
  riwayat_pendidikan_id: string
  kedisiplinan: number | null
  ibadah: number | null
  kesopanan: number | null
  kebersihan: number | null
  kemandirian: number | null
}

type CatatanRankSqlRow = {
  riwayat_pendidikan_id: string
  catatan_wali_kelas: string | null
}

type PinnedRankSqlRow = {
  riwayat_pendidikan_id: string
  ranking_kelas: number | null
}

export async function getTahunAjaranList() {
  return query<TahunAjaranSqlRow>('SELECT id, nama, is_active FROM tahun_ajaran ORDER BY id DESC')
}

// D1 batasi max 100 bound param/query. Pecah IN (...) dan batch() agar kelas
// dengan santri/kitab banyak tidak kena batas D1.
const SQL_VAR_CHUNK = 90
const BATCH_CHUNK = 80

async function chunkedBatch(statements: { sql: string; params?: unknown[] }[]) {
  for (let i = 0; i < statements.length; i += BATCH_CHUNK) {
    await batch(statements.slice(i, i + BATCH_CHUNK))
  }
}

async function getKelasMeta(kelasId: string): Promise<
  (LegerKelasMeta & { marhalah_id: number | null; tahun_ajaran_id: number | null }) | null
> {
  const row = await queryOne<KelasMetaSqlRow>(`
    SELECT k.id, k.nama_kelas, k.marhalah_id, k.tahun_ajaran_id,
           COALESCE(m.nama, '-') AS marhalah_nama,
           COALESCE(ta.nama, '-') AS tahun_ajaran_nama,
           COALESCE(u.full_name, '') AS wali_kelas_nama
    FROM kelas k
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    LEFT JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id
    LEFT JOIN users u ON u.id = k.wali_kelas_id
    WHERE k.id = ?
    LIMIT 1
  `, [kelasId])

  if (!row) return null
  return {
    id: String(row.id),
    nama_kelas: String(row.nama_kelas || '-'),
    marhalah_nama: String(row.marhalah_nama || '-'),
    tahun_ajaran_nama: String(row.tahun_ajaran_nama || '-'),
    wali_kelas_nama: String(row.wali_kelas_nama || ''),
    marhalah_id: row.marhalah_id != null ? Number(row.marhalah_id) : null,
    tahun_ajaran_id: row.tahun_ajaran_id != null ? Number(row.tahun_ajaran_id) : null,
  }
}

async function getNilaiChunked(riwayatIds: string[], semester: number): Promise<NilaiAkademikSqlRow[]> {
  const out: NilaiAkademikSqlRow[] = []
  for (let i = 0; i < riwayatIds.length; i += SQL_VAR_CHUNK) {
    const part = riwayatIds.slice(i, i + SQL_VAR_CHUNK)
    const ph = part.map(() => '?').join(',')
    const rows = await query<NilaiAkademikSqlRow>(`
      SELECT na.riwayat_pendidikan_id, na.kitab_id, na.mapel_id, na.nilai
      FROM nilai_akademik na
      WHERE na.riwayat_pendidikan_id IN (${ph})
        AND na.semester = ?
        AND na.kitab_id IS NOT NULL
        AND na.nilai IS NOT NULL
    `, [...part, semester])
    out.push(...rows)
  }
  return out
}

// Strict: hanya tampilkan kitab aktif yang memang di-assign di modul Pembagian Kitab Guru
// untuk kelas & marhalah tersebut pada tahun ajaran terkait.
async function getKitabColumnsForKelas(kelasId: string): Promise<LegerKitabCol[]> {
  await ensureGuruKitabSchema()
  const kelas = await getKelasMeta(kelasId)
  if (!kelas?.tahun_ajaran_id) return []

  const marhalahId = kelas.marhalah_id
  const rows = await query<{
    id: number
    nama_kitab: string
    mapel_id: number | null
    mapel_nama: string | null
  }>(`
    SELECT DISTINCT kb.id, kb.nama_kitab, kb.mapel_id, mp.nama AS mapel_nama
    FROM guru_kitab_assignment a
    JOIN kitab kb ON kb.id = a.kitab_id
    LEFT JOIN mapel mp ON mp.id = kb.mapel_id
    WHERE a.tahun_ajaran_id = ?
      AND a.kelas_id = ?
      AND a.is_active = 1
      AND (? IS NULL OR kb.marhalah_id = ?)
    ORDER BY kb.nama_kitab ASC
  `, [kelas.tahun_ajaran_id, kelasId, marhalahId, marhalahId])

  return rows
    .map(kt => ({
      id: String(kt.id),
      kitab_id: Number(kt.id),
      mapel_id: kt.mapel_id != null ? Number(kt.mapel_id) : null,
      nama: String(kt.nama_kitab || '-'),
      mapel_nama: kt.mapel_nama ? String(kt.mapel_nama) : null,
    }))
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id-ID'))
}

async function getKitabMapelIdLookup(kitabIds: number[]): Promise<Map<number, number | null>> {
  const map = new Map<number, number | null>()
  const unique = Array.from(new Set(kitabIds.filter(id => Number.isInteger(id) && id > 0)))
  for (let i = 0; i < unique.length; i += SQL_VAR_CHUNK) {
    const part = unique.slice(i, i + SQL_VAR_CHUNK)
    const ph = part.map(() => '?').join(',')
    const rows = await query<{ id: number; mapel_id: number | null }>(
      `SELECT id, mapel_id FROM kitab WHERE id IN (${ph})`,
      part
    )
    for (const r of rows) map.set(Number(r.id), r.mapel_id != null ? Number(r.mapel_id) : null)
  }
  return map
}

export async function getKelasListForLeger(tahunAjaranId?: number) {
  const session = await getSession()
  if (!session) return []

  let taId = tahunAjaranId
  if (!taId) {
    const aktif = await getCachedTahunAjaranAktif()
    taId = aktif?.id
  }

  let sql = `
    SELECT k.id, k.nama_kelas,
           COALESCE(m.nama, '-') AS marhalah_nama,
           COALESCE(ta.nama, '-') AS tahun_ajaran_nama,
           COALESCE(u.full_name, '') AS wali_kelas_nama
    FROM kelas k
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    LEFT JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id
    LEFT JOIN users u ON u.id = k.wali_kelas_id
    WHERE k.tahun_ajaran_id = ?
  `
  const params: unknown[] = [taId]

  const ownIds = await getOwnKelasIds(session, { tahunAjaranId: taId })
  if (ownIds !== null) {
    if (ownIds.length === 0) return []
    sql += ` AND k.id IN (${ownIds.map(() => '?').join(',')})`
    params.push(...ownIds)
  }

  const data = await query<KelasListSqlRow>(sql, params)
  return data.sort((a, b) =>
    a.nama_kelas.localeCompare(b.nama_kelas, undefined, { numeric: true, sensitivity: 'base' })
  )
}

async function assertKelasAccess(kelasIds: string[]): Promise<boolean> {
  const session = await getSession()
  if (!session || !kelasIds.length) return false
  const own = await getOwnKelasIds(session)
  if (own === null) return true
  return kelasIds.every(id => own.includes(String(id)))
}

async function assertRiwayatAccess(riwayatIds: string[]): Promise<boolean> {
  const session = await getSession()
  if (!session || !riwayatIds.length) return false
  const own = await getOwnKelasIds(session)
  if (own === null) return true
  for (let i = 0; i < riwayatIds.length; i += SQL_VAR_CHUNK) {
    const part = riwayatIds.slice(i, i + SQL_VAR_CHUNK)
    const ph = part.map(() => '?').join(',')
    const rows = await query<{ kelas_id: string }>(
      `SELECT DISTINCT kelas_id FROM riwayat_pendidikan WHERE id IN (${ph})`,
      part
    )
    if (!rows.length || !rows.every(r => own.includes(String(r.kelas_id)))) return false
  }
  return true
}

export async function getKitabPeganganForKelas(kelasId: string, tahunAjaranId?: number) {
  await ensureGuruKitabSchema()
  const session = await getSession()
  if (!session || !kelasId) return []
  if (!(await assertKelasAccess([kelasId]))) return []

  const kelas = await getKelasMeta(kelasId)
  const taId = tahunAjaranId || kelas?.tahun_ajaran_id
  if (!taId) return []

  const marhalahId = kelas?.marhalah_id ?? null
  const rows = await query<KitabPeganganSqlRow>(`
    SELECT
      a.sesi,
      a.hari_index,
      a.guru_id,
      dg.nama_lengkap AS guru_nama,
      a.kitab_id,
      kb.nama_kitab AS kitab_nama
    FROM guru_kitab_assignment a
    JOIN kitab kb ON kb.id = a.kitab_id
    JOIN data_guru dg ON dg.id = a.guru_id
    WHERE a.tahun_ajaran_id = ?
      AND a.kelas_id = ?
      AND a.is_active = 1
      AND (? IS NULL OR kb.marhalah_id = ?)
    ORDER BY
      CASE a.sesi WHEN 'shubuh' THEN 0 WHEN 'ashar' THEN 1 ELSE 2 END,
      COALESCE(a.hari_index, -1),
      kb.nama_kitab,
      dg.nama_lengkap
  `, [taId, kelasId, marhalahId, marhalahId])

  const seen = new Set<string>()
  return rows
    .filter(row => {
      const key = `${row.kitab_id}:${row.guru_id}:${row.sesi}:${row.hari_index ?? 'default'}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .map(row => ({
      id: `${row.kitab_id}:${row.guru_id}:${row.sesi}:${row.hari_index ?? 'default'}`,
      kitab_id: Number(row.kitab_id),
      kitab_nama: row.kitab_nama || '-',
      sesi: row.sesi,
      guru_id: Number(row.guru_id),
      guru_nama: row.guru_nama || '-',
      label: `${row.kitab_nama || '-'} — ${row.sesi} / ${row.guru_nama || '-'}`,
    }))
}

export async function getLegerData(kelasId: string, semester: number): Promise<{
  kitab: LegerKitabCol[]
  kitabDiujikan: string[]
  siswa: LegerSiswaRow[]
  kelasMeta: LegerKelasMeta | null
}> {
  if (!(await assertKelasAccess([kelasId]))) {
    return { kitab: [], kitabDiujikan: [], siswa: [], kelasMeta: null }
  }

  const [kelasMetaRaw, kitabList, santriList] = await Promise.all([
    getKelasMeta(kelasId),
    getKitabColumnsForKelas(kelasId),
    query<LegerSantriSqlRow>(`
      SELECT rp.id,
             s.id AS santri_id, s.nama_lengkap, s.nis,
             r.jumlah_nilai, r.rata_rata, r.ranking_kelas, r.predikat
      FROM riwayat_pendidikan rp
      JOIN santri s ON s.id = rp.santri_id
      LEFT JOIN ranking r ON r.riwayat_pendidikan_id = rp.id AND r.semester = ?
      WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
      ORDER BY s.nama_lengkap
      LIMIT 1000
    `, [semester, kelasId]),
  ])

  const kelasMeta: LegerKelasMeta | null = kelasMetaRaw
    ? {
        id: kelasMetaRaw.id,
        nama_kelas: kelasMetaRaw.nama_kelas,
        marhalah_nama: kelasMetaRaw.marhalah_nama,
        tahun_ajaran_nama: kelasMetaRaw.tahun_ajaran_nama,
        wali_kelas_nama: kelasMetaRaw.wali_kelas_nama,
      }
    : null

  if (!santriList.length || !kitabList.length) {
    return { kitab: kitabList, kitabDiujikan: [], siswa: [], kelasMeta }
  }

  const riwayatIds = santriList.map(s => s.id)
  const nilaiList = await getNilaiChunked(riwayatIds, semester)
  const assignedKitabIds = new Set(kitabList.map(k => k.id))

  const nilaiMap = new Map<string, number>()
  const kitabDiujikan = new Set<string>()
  for (const n of nilaiList) {
    const key = String(n.kitab_id)
    if (!assignedKitabIds.has(key)) continue
    nilaiMap.set(`${n.riwayat_pendidikan_id}:${key}`, Number(n.nilai))
    kitabDiujikan.add(key)
  }

  const legerSiswa: LegerSiswaRow[] = santriList.map(s => {
    const nilaiPerKitab: Record<string, number | null> = {}
    for (const k of kitabList) {
      const val = nilaiMap.get(`${s.id}:${k.id}`)
      nilaiPerKitab[k.id] = val !== undefined ? val : null
    }
    const { jumlah, rata, predikat } = hitungRingkasanSiswa(nilaiPerKitab, kitabList)
    const hasAnyNilai = Object.values(nilaiPerKitab).some(v => v !== null)
    const parsedRank = Number(s.ranking_kelas)
    return {
      id: s.id,
      riwayat_id: s.id,
      nis: s.nis || '-',
      nama: s.nama_lengkap || 'Tanpa Nama',
      nilai: nilaiPerKitab,
      jumlah,
      rata,
      predikat: hasAnyNilai ? predikat : '-',
      rank: Number.isInteger(parsedRank) && parsedRank > 0 ? parsedRank : '-',
    }
  })

  legerSiswa.sort((a, b) => a.nama.localeCompare(b.nama, 'id-ID'))
  return { kitab: kitabList, kitabDiujikan: Array.from(kitabDiujikan), siswa: legerSiswa, kelasMeta }
}

export async function simpanNilaiCells(
  semester: number,
  cells: { riwayat_id: string; kitab_id: number; nilai: number | string | null | undefined }[]
) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!cells.length) return { success: true, count: 0 }

  // Deduplikasi per (riwayat_id, kitab_id): nilai terakhir menang.
  const deduped = new Map<string, { riwayat_id: string; kitab_id: number; nilai: number | null }>()
  for (const cell of cells) {
    const kitabId = Number(cell.kitab_id)
    if (!cell.riwayat_id || !Number.isInteger(kitabId) || kitabId <= 0) continue
    deduped.set(`${cell.riwayat_id}:${kitabId}`, {
      riwayat_id: cell.riwayat_id,
      kitab_id: kitabId,
      nilai: normalizeNilaiInput(cell.nilai),
    })
  }
  const uniqueCells = Array.from(deduped.values())
  if (!uniqueCells.length) return { error: 'Tidak ada sel nilai yang valid.' }

  const uniqueRiwayatIds = Array.from(new Set(uniqueCells.map(c => c.riwayat_id)))
  if (!(await assertRiwayatAccess(uniqueRiwayatIds))) {
    return { error: 'Akses kelas ditolak.' }
  }

  const mapelByKitab = await getKitabMapelIdLookup(uniqueCells.map(c => c.kitab_id))
  const statements: { sql: string; params?: unknown[] }[] = []

  for (const cell of uniqueCells) {
    if (cell.nilai === null) {
      statements.push({
        sql: `DELETE FROM nilai_akademik WHERE riwayat_pendidikan_id = ? AND kitab_id = ? AND semester = ?`,
        params: [cell.riwayat_id, cell.kitab_id, semester],
      })
    } else {
      const mapelId = mapelByKitab.get(cell.kitab_id) ?? null
      statements.push({
        sql: `INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, kitab_id, mapel_id, semester, nilai)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(riwayat_pendidikan_id, kitab_id, semester) WHERE kitab_id IS NOT NULL
              DO UPDATE SET nilai = excluded.nilai, mapel_id = excluded.mapel_id`,
        params: [generateId(), cell.riwayat_id, cell.kitab_id, mapelId, semester, cell.nilai],
      })
    }
  }

  await chunkedBatch(statements)

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_rapor',
    action: 'update',
    fiturHref: '/dashboard/akademik/leger',
    logKind: 'update',
    entityType: 'nilai_rapor_cells',
    entityId: `semester:${semester}`,
    entityLabel: 'Autosave nilai rapor',
    summary: `Menyimpan ${statements.length} sel nilai rapor`,
    details: { semester, total_cells: statements.length, total_santri: uniqueRiwayatIds.length },
  })

  revalidatePath('/dashboard/laporan/rapor')
  return { success: true, count: statements.length }
}

export async function simpanNilaiMatrix(
  semester: number,
  data: { riwayat_id: string; nilai: Record<string, number | string | null | undefined> }[]
) {
  const cells: { riwayat_id: string; kitab_id: number; nilai: number | string | null | undefined }[] = []
  for (const row of data) {
    for (const [colKey, rawValue] of Object.entries(row.nilai || {})) {
      const kitabId = Number(colKey)
      if (!Number.isInteger(kitabId) || kitabId <= 0) continue
      cells.push({ riwayat_id: row.riwayat_id, kitab_id: kitabId, nilai: rawValue })
    }
  }
  const res = await simpanNilaiCells(semester, cells)
  if ('success' in res && res.success) revalidatePath('/dashboard/akademik/leger')
  return res
}

export async function getDataNilaiPerKitab(kelasId: string, kitabId: number, semester: number) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const rows = await query<PerKitabSqlRow>(`
    SELECT rp.id AS riwayat_id, s.nis, s.nama_lengkap, na.nilai
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    LEFT JOIN nilai_akademik na ON na.riwayat_pendidikan_id = rp.id
         AND na.kitab_id = ? AND na.semester = ?
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [kitabId, semester, kelasId])

  return rows.map(r => ({
    riwayat_id: r.riwayat_id,
    nis: r.nis || '-',
    nama: r.nama_lengkap || 'Tanpa Nama',
    nilai: r.nilai === null || r.nilai === undefined ? '' : Number(r.nilai),
  }))
}

export async function simpanNilaiPerKitab(
  semester: number,
  kitabId: number,
  data: { riwayat_id: string; nilai: number | string | null | undefined }[]
) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!data.length) return { error: 'Tidak ada data.' }
  if (!(await assertRiwayatAccess(data.map(item => item.riwayat_id)))) return { error: 'Akses kelas ditolak.' }

  const kitabRow = await queryOne<{ mapel_id: number | null; nama_kitab: string }>(
    'SELECT mapel_id, nama_kitab FROM kitab WHERE id = ? LIMIT 1',
    [kitabId]
  )
  const mapelId = kitabRow?.mapel_id != null ? Number(kitabRow.mapel_id) : null

  const statements = data.map(item => {
    const normalized = normalizeNilaiInput(item.nilai)
    if (normalized === null) {
      return {
        sql: `DELETE FROM nilai_akademik WHERE riwayat_pendidikan_id = ? AND kitab_id = ? AND semester = ?`,
        params: [item.riwayat_id, kitabId, semester],
      }
    }
    return {
      sql: `INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, kitab_id, mapel_id, semester, nilai)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(riwayat_pendidikan_id, kitab_id, semester) WHERE kitab_id IS NOT NULL
            DO UPDATE SET nilai = excluded.nilai, mapel_id = excluded.mapel_id`,
      params: [generateId(), item.riwayat_id, kitabId, mapelId, semester, normalized],
    }
  })

  await chunkedBatch(statements)

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_rapor',
    action: 'update',
    fiturHref: '/dashboard/akademik/leger',
    logKind: 'update',
    entityType: 'nilai_kitab_batch',
    entityId: `${kitabId}:${semester}`,
    entityLabel: `Nilai kitab ${kitabRow?.nama_kitab || kitabId}`,
    summary: `Menyimpan nilai kitab ${kitabRow?.nama_kitab || kitabId} untuk ${data.length} santri`,
    details: { kitab_id: kitabId, semester, total_santri: data.length },
  })

  revalidatePath('/dashboard/akademik/leger')
  revalidatePath('/dashboard/laporan/rapor')
  return { success: true, count: data.length }
}

export async function getDataKepribadian(kelasId: string, semester: number) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const rows = await query<KepribadianSqlRow>(`
    SELECT rp.id AS riwayat_id, s.nis, s.nama_lengkap,
           na.kedisiplinan, na.kebersihan, na.kesopanan, na.ibadah, na.kemandirian
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    LEFT JOIN nilai_akhlak na ON na.riwayat_pendidikan_id = rp.id AND na.semester = ?
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [semester, kelasId])

  return rows.map(r => ({
    riwayat_id: r.riwayat_id,
    nis: r.nis || '-',
    nama: r.nama_lengkap || 'Tanpa Nama',
    kedisiplinan: scoreToKepribadianCode(r.kedisiplinan ?? 80),
    kebersihan: scoreToKepribadianCode(r.kebersihan ?? 80),
    kesopanan: scoreToKepribadianCode(r.kesopanan ?? 80),
    ibadah: scoreToKepribadianCode(r.ibadah ?? 80),
    kemandirian: scoreToKepribadianCode(r.kemandirian ?? 80),
  }))
}

export async function simpanKepribadian(semester: number, data: KepribadianInputRow[]) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!data.length) return { error: 'Tidak ada data.' }
  if (!(await assertRiwayatAccess(data.map(item => item.riwayat_id)))) return { error: 'Akses kelas ditolak.' }

  await chunkedBatch(data.map(item => ({
    sql: `INSERT INTO nilai_akhlak (id, riwayat_pendidikan_id, semester, kedisiplinan, kebersihan, kesopanan, ibadah, kemandirian)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET
            kedisiplinan = excluded.kedisiplinan, kebersihan = excluded.kebersihan,
            kesopanan = excluded.kesopanan, ibadah = excluded.ibadah, kemandirian = excluded.kemandirian`,
    params: [
      generateId(),
      item.riwayat_id,
      semester,
      codeToKepribadianScore(item.kedisiplinan),
      codeToKepribadianScore(item.kebersihan),
      codeToKepribadianScore(item.kesopanan),
      codeToKepribadianScore(item.ibadah),
      codeToKepribadianScore(item.kemandirian),
    ],
  })))

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_rapor',
    action: 'update',
    fiturHref: '/dashboard/akademik/leger',
    logKind: 'update',
    entityType: 'nilai_kepribadian_batch',
    entityId: `kepribadian:${semester}`,
    entityLabel: 'Nilai kepribadian',
    summary: `Menyimpan nilai kepribadian untuk ${data.length} santri`,
    details: { semester, total_santri: data.length },
  })

  revalidatePath('/dashboard/laporan/rapor')
  return { success: true }
}

export async function getDataCatatanWali(kelasId: string, semester: number) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const rows = await query<CatatanSqlRow>(`
    SELECT rp.id AS riwayat_id, s.nis, s.nama_lengkap, r.catatan_wali_kelas
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    LEFT JOIN ranking r ON r.riwayat_pendidikan_id = rp.id AND r.semester = ?
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [semester, kelasId])

  return rows.map(r => ({
    riwayat_id: r.riwayat_id,
    nis: r.nis || '-',
    nama: r.nama_lengkap || 'Tanpa Nama',
    catatan_wali_kelas: r.catatan_wali_kelas ?? '',
  }))
}

export async function simpanCatatanWali(semester: number, data: { riwayat_id: string; catatan: string }[]) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!data.length) return { error: 'Tidak ada data.' }
  if (!(await assertRiwayatAccess(data.map(item => item.riwayat_id)))) return { error: 'Akses kelas ditolak.' }

  await chunkedBatch(data.map(item => ({
    sql: `INSERT INTO ranking (id, riwayat_pendidikan_id, semester, catatan_wali_kelas)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET catatan_wali_kelas = excluded.catatan_wali_kelas`,
    params: [generateId(), item.riwayat_id, semester, String(item.catatan ?? '')],
  })))

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_rapor',
    action: 'update',
    fiturHref: '/dashboard/akademik/leger',
    logKind: 'update',
    entityType: 'catatan_wali_batch',
    entityId: `catatan:${semester}`,
    entityLabel: 'Catatan wali kelas',
    summary: `Menyimpan catatan wali kelas untuk ${data.length} santri`,
    details: { semester, total_santri: data.length },
  })

  revalidatePath('/dashboard/laporan/rapor')
  return { success: true }
}

export async function getDataSantriPerKelas(kelasId: string) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const data = await query<SantriKelasSqlRow>(`
    SELECT rp.id, s.nis, s.nama_lengkap
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [kelasId])

  return data.map(d => ({
    riwayat_id: d.id,
    nis: d.nis ?? '',
    nama: d.nama_lengkap ?? '',
  }))
}

async function loadExcelContextForKelas(kelasId: string, semester: number) {
  const [kelasMetaRaw, kitabList, santriList] = await Promise.all([
    getKelasMeta(kelasId),
    getKitabColumnsForKelas(kelasId),
    getDataSantriPerKelas(kelasId),
  ])

  const kelasMeta: LegerKelasMeta | null = kelasMetaRaw
    ? {
        id: kelasMetaRaw.id,
        nama_kelas: kelasMetaRaw.nama_kelas,
        marhalah_nama: kelasMetaRaw.marhalah_nama,
        tahun_ajaran_nama: kelasMetaRaw.tahun_ajaran_nama,
        wali_kelas_nama: kelasMetaRaw.wali_kelas_nama,
      }
    : null

  const existingNilaiMap = new Map<string, number>()
  const existingAkhlakMap = new Map<string, ExistingAkhlakCodes>()
  const existingCatatanMap = new Map<string, string>()

  if (santriList.length > 0) {
    const riwayatIds = santriList.map(s => s.riwayat_id)
    const assignedKitabIds = new Set(kitabList.map(k => k.id))

    const nilaiRows = await getNilaiChunked(riwayatIds, semester)
    for (const n of nilaiRows) {
      const kKey = String(n.kitab_id)
      if (!assignedKitabIds.has(kKey)) continue
      existingNilaiMap.set(`${n.riwayat_pendidikan_id}:${kKey}`, Number(n.nilai))
    }

    for (let i = 0; i < riwayatIds.length; i += SQL_VAR_CHUNK) {
      const part = riwayatIds.slice(i, i + SQL_VAR_CHUNK)
      const ph = part.map(() => '?').join(',')
      const [akhlakRows, catatanRows] = await Promise.all([
        query<AkhlakSqlRow>(
          `SELECT riwayat_pendidikan_id, kedisiplinan, ibadah, kesopanan, kebersihan, kemandirian
           FROM nilai_akhlak
           WHERE riwayat_pendidikan_id IN (${ph}) AND semester = ?`,
          [...part, semester]
        ),
        query<CatatanRankSqlRow>(
          `SELECT riwayat_pendidikan_id, catatan_wali_kelas
           FROM ranking
           WHERE riwayat_pendidikan_id IN (${ph}) AND semester = ?`,
          [...part, semester]
        ),
      ])

      for (const a of akhlakRows) {
        existingAkhlakMap.set(String(a.riwayat_pendidikan_id), {
          kedisiplinan: scoreToKepribadianCode(a.kedisiplinan ?? 80),
          ibadah: scoreToKepribadianCode(a.ibadah ?? 80),
          kesopanan: scoreToKepribadianCode(a.kesopanan ?? 80),
          kebersihan: scoreToKepribadianCode(a.kebersihan ?? 80),
          kemandirian: scoreToKepribadianCode(a.kemandirian ?? 80),
        })
      }

      for (const c of catatanRows) {
        const text = String(c.catatan_wali_kelas ?? '').trim()
        if (text) existingCatatanMap.set(String(c.riwayat_pendidikan_id), text)
      }
    }
  }

  return {
    kelasMeta,
    kitabList,
    santriList,
    existingNilaiMap,
    existingAkhlakMap,
    existingCatatanMap,
  }
}

export async function getExcelTemplateData(kelasId: string, semester: number) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!(await assertKelasAccess([kelasId]))) return { error: 'Akses kelas ditolak.' }

  const ctx = await loadExcelContextForKelas(kelasId, semester)
  const rows = ctx.santriList.map(s => {
    const nilai: Record<string, number | null> = {}
    for (const k of ctx.kitabList) {
      const existing = ctx.existingNilaiMap.get(`${s.riwayat_id}:${k.id}`)
      nilai[k.id] = existing !== undefined ? existing : null
    }
    const akhlak = ctx.existingAkhlakMap.get(s.riwayat_id)
    const kepribadian: Record<string, string> = {}
    for (const f of KEPRIBADIAN_FIELDS) {
      kepribadian[f.key] = akhlak ? akhlak[f.key] : ''
    }
    return {
      riwayat_id: s.riwayat_id,
      nis: s.nis || '',
      nama: s.nama || '',
      nilai,
      kepribadian,
      catatan_wali_kelas: ctx.existingCatatanMap.get(s.riwayat_id) ?? '',
    }
  })

  return {
    success: true as const,
    kelasMeta: ctx.kelasMeta,
    kitab: ctx.kitabList,
    rows,
  }
}

export async function previewImportNilaiExcel(
  kelasId: string,
  semester: number,
  rawRows: Record<string, unknown>[]
) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!(await assertKelasAccess([kelasId]))) return { error: 'Akses kelas ditolak.' }

  const ctx = await loadExcelContextForKelas(kelasId, semester)
  if (!ctx.kitabList.length) {
    return { error: 'Kelas ini belum memiliki kitab yang di-assign di Pembagian Kitab Guru.' }
  }
  if (!ctx.santriList.length) {
    return { error: 'Kelas ini belum memiliki santri aktif.' }
  }

  const diff = computeExcelImportDiff({
    rows: rawRows,
    santriList: ctx.santriList,
    kitabCols: ctx.kitabList,
    existingNilai: ctx.existingNilaiMap,
    existingAkhlak: ctx.existingAkhlakMap,
    existingCatatan: ctx.existingCatatanMap,
  })

  return {
    success: true as const,
    kitab: ctx.kitabList,
    diff,
  }
}

export async function simpanNilaiExcelUpsert(
  kelasId: string,
  semester: number,
  rawRows: Record<string, unknown>[],
  options: { allowUpdate?: boolean } = {}
) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!(await assertKelasAccess([kelasId]))) return { error: 'Akses kelas ditolak.' }

  const ctx = await loadExcelContextForKelas(kelasId, semester)
  if (!ctx.kitabList.length) {
    return { error: 'Kelas ini belum memiliki kitab yang di-assign di Pembagian Kitab Guru.' }
  }
  if (!ctx.santriList.length) {
    return { error: 'Kelas ini belum memiliki santri aktif.' }
  }

  const diff = computeExcelImportDiff({
    rows: rawRows,
    santriList: ctx.santriList,
    kitabCols: ctx.kitabList,
    existingNilai: ctx.existingNilaiMap,
    existingAkhlak: ctx.existingAkhlakMap,
    existingCatatan: ctx.existingCatatanMap,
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

  if (diff.inserts.length === 0 && diff.updates.length === 0) {
    return {
      success: true as const,
      inserted: 0,
      updated: 0,
      unchanged: diff.unchangedCount,
      skippedEmpty: diff.skippedEmptyCount,
    }
  }

  const kitabById = new Map(ctx.kitabList.map(k => [k.id, k]))
  const statements: { sql: string; params?: unknown[] }[] = []

  // 1. Akademik (hanya sel yang insert/update)
  const akademikItems = [
    ...diff.inserts.filter(i => i.kategori === 'akademik'),
    ...diff.updates.filter(u => u.kategori === 'akademik'),
  ]
  for (const item of akademikItems) {
    const kitab = kitabById.get(item.key)
    if (!kitab) continue
    const nilai = Number(item.nilaiBaru)
    statements.push({
      sql: `INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, kitab_id, mapel_id, semester, nilai)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(riwayat_pendidikan_id, kitab_id, semester) WHERE kitab_id IS NOT NULL
            DO UPDATE SET nilai = excluded.nilai, mapel_id = excluded.mapel_id`,
      params: [generateId(), item.riwayat_id, kitab.kitab_id, kitab.mapel_id, semester, nilai],
    })
  }

  // 2. Kepribadian (gabungkan per santri dengan data eksisting agar field lain tetap aman)
  const akhlakDeltaByRiwayat = new Map<string, Partial<ExistingAkhlakCodes>>()
  for (const item of [
    ...diff.inserts.filter(i => i.kategori === 'kepribadian'),
    ...diff.updates.filter(u => u.kategori === 'kepribadian'),
  ]) {
    const patch = akhlakDeltaByRiwayat.get(item.riwayat_id) || {}
    patch[item.key as keyof ExistingAkhlakCodes] = item.nilaiBaru as KepribadianCode
    akhlakDeltaByRiwayat.set(item.riwayat_id, patch)
  }
  for (const [riwayatId, patch] of akhlakDeltaByRiwayat) {
    const base = ctx.existingAkhlakMap.get(riwayatId) ?? {
      kedisiplinan: 'B' as KepribadianCode,
      ibadah: 'B' as KepribadianCode,
      kesopanan: 'B' as KepribadianCode,
      kebersihan: 'B' as KepribadianCode,
      kemandirian: 'B' as KepribadianCode,
    }
    const merged = { ...base, ...patch }
    statements.push({
      sql: `INSERT INTO nilai_akhlak (id, riwayat_pendidikan_id, semester, kedisiplinan, kebersihan, kesopanan, ibadah, kemandirian)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET
              kedisiplinan = excluded.kedisiplinan, kebersihan = excluded.kebersihan,
              kesopanan = excluded.kesopanan, ibadah = excluded.ibadah, kemandirian = excluded.kemandirian`,
      params: [
        generateId(),
        riwayatId,
        semester,
        codeToKepribadianScore(merged.kedisiplinan),
        codeToKepribadianScore(merged.kebersihan),
        codeToKepribadianScore(merged.kesopanan),
        codeToKepribadianScore(merged.ibadah),
        codeToKepribadianScore(merged.kemandirian),
      ],
    })
  }

  // 3. Catatan wali kelas
  for (const item of [
    ...diff.inserts.filter(i => i.kategori === 'catatan'),
    ...diff.updates.filter(u => u.kategori === 'catatan'),
  ]) {
    statements.push({
      sql: `INSERT INTO ranking (id, riwayat_pendidikan_id, semester, catatan_wali_kelas)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET catatan_wali_kelas = excluded.catatan_wali_kelas`,
      params: [generateId(), item.riwayat_id, semester, item.nilaiBaru],
    })
  }

  if (statements.length > 0) {
    await chunkedBatch(statements)
  }

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_rapor',
    action: 'update',
    fiturHref: '/dashboard/akademik/leger',
    logKind: 'update',
    entityType: 'nilai_import_upsert',
    entityId: `${kelasId}:${semester}`,
    entityLabel: 'Import Excel nilai rapor (upsert)',
    summary: `Import Excel: ${diff.inserts.length} baru, ${diff.updates.length} update, ${diff.unchangedCount} sama`,
    details: {
      kelas_id: kelasId,
      semester,
      inserted: diff.inserts.length,
      updated: diff.updates.length,
      unchanged: diff.unchangedCount,
      skipped_empty: diff.skippedEmptyCount,
      kitab_count: ctx.kitabList.length,
    },
  })

  revalidatePath('/dashboard/akademik/leger')
  revalidatePath('/dashboard/laporan/rapor')

  return {
    success: true as const,
    inserted: diff.inserts.length,
    updated: diff.updates.length,
    unchanged: diff.unchangedCount,
    skippedEmpty: diff.skippedEmptyCount,
  }
}

export async function hitungDanSimpanLeger(
  kelasId: string,
  semester: number,
  opts: { force?: boolean; skipLog?: boolean } = {}
) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!(await assertKelasAccess([kelasId]))) return { error: 'Akses kelas ditolak.' }

  const leger = await getLegerData(kelasId, semester)
  const { siswa, kitab } = leger
  if (!kitab.length) return { error: 'Belum ada kitab yang di-assign untuk kelas ini di Pembagian Kitab Guru.' }
  if (!siswa.length) return { error: 'Tidak ada siswa aktif di kelas ini.' }

  // Jangan hitung/rangking kelas yang seluruh nilainya masih 0/kosong agar tidak terisi urutan abjad A.
  const hasAnyPositiveNilai = siswa.some(s => s.jumlah > 0)
  if (!hasAnyPositiveNilai) {
    await execute(
      `UPDATE ranking
       SET ranking_kelas = 0
       WHERE semester = ?
         AND sumber = 'guru'
         AND COALESCE(jumlah_nilai, 0) <= 0
         AND riwayat_pendidikan_id IN (
           SELECT id FROM riwayat_pendidikan WHERE kelas_id = ?
         )`,
      [semester, kelasId]
    )
    revalidatePath('/dashboard/akademik/leger')
    revalidatePath('/dashboard/akademik/ranking')
    revalidatePath('/dashboard/laporan/rapor')
    return {
      error: 'Belum ada nilai yang diinput di kelas ini (semua nilai masih 0).',
    }
  }

  const allIds = siswa.map(s => s.riwayat_id)
  const pinnedRanks = new Set<number>()
  const pinnedIds = new Set<string>()
  if (!opts.force) {
    for (let i = 0; i < allIds.length; i += SQL_VAR_CHUNK) {
      const part = allIds.slice(i, i + SQL_VAR_CHUNK)
      const ph = part.map(() => '?').join(',')
      const rows = await query<PinnedRankSqlRow>(
        `SELECT riwayat_pendidikan_id, ranking_kelas FROM ranking
         WHERE semester = ? AND sumber = 'sekpen' AND riwayat_pendidikan_id IN (${ph})`,
        [semester, ...part]
      )
      rows.forEach(r => {
        pinnedIds.add(String(r.riwayat_pendidikan_id))
        if (r.ranking_kelas != null) pinnedRanks.add(Number(r.ranking_kelas))
      })
    }
  }

  // Pembagi = jumlah seluruh kitab yang di-assign untuk kelas/marhalah ini (kitab.length),
  // sehingga santri dengan nilai kosong tidak mendapat rata-rata yang melambung.
  const kalkulasi = siswa
    .filter(s => !pinnedIds.has(String(s.riwayat_id)))
    .map(s => {
      const { jumlah, rata } = hitungRingkasanSiswa(s.nilai, kitab)
      return {
        riwayat_pendidikan_id: s.riwayat_id,
        semester,
        jumlah_nilai: jumlah,
        rata_rata: rata,
      }
    })

  kalkulasi.sort((a, b) => b.rata_rata - a.rata_rata || b.jumlah_nilai - a.jumlah_nilai)

  const ranked = kalkulasi.map(item => ({ ...item, ranking_kelas: 0 }))
  let nextRank = 1
  for (const item of ranked) {
    // Santri dengan jumlah nilai 0/kosong tidak ikut diberi ranking agar tidak naik berdasarkan abjad A.
    if (item.jumlah_nilai <= 0) {
      item.ranking_kelas = 0
      continue
    }
    while (pinnedRanks.has(nextRank)) nextRank++
    item.ranking_kelas = nextRank
    nextRank++
  }

  const conflictClause = opts.force
    ? `ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET
        jumlah_nilai = excluded.jumlah_nilai,
        rata_rata = excluded.rata_rata,
        ranking_kelas = excluded.ranking_kelas,
        predikat = excluded.predikat,
        sumber = 'guru'`
    : `ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET
        jumlah_nilai = excluded.jumlah_nilai,
        rata_rata = excluded.rata_rata,
        ranking_kelas = excluded.ranking_kelas,
        predikat = excluded.predikat
      WHERE ranking.sumber != 'sekpen'`

  await chunkedBatch(
    ranked.map(item => {
      const predikat = item.jumlah_nilai > 0 ? getPredikatNilai(item.rata_rata) : null
      return {
        sql: `INSERT INTO ranking (id, riwayat_pendidikan_id, semester, jumlah_nilai, rata_rata, ranking_kelas, predikat, sumber)
              VALUES (?, ?, ?, ?, ?, ?, ?, 'guru')
              ${conflictClause}`,
        params: [
          generateId(),
          item.riwayat_pendidikan_id,
          item.semester,
          item.jumlah_nilai,
          item.rata_rata,
          item.ranking_kelas,
          predikat,
        ],
      }
    })
  )

  const rankedCount = ranked.filter(item => item.jumlah_nilai > 0).length

  if (!opts.skipLog) {
    await logActivity({
      actor: actorFromSession(session),
      module: 'akademik_leger',
      action: 'update',
      fiturHref: '/dashboard/akademik/leger',
      logKind: 'update',
      entityType: 'ranking_batch',
      entityId: `${kelasId}:${semester}`,
      entityLabel: `Leger semester ${semester}`,
      summary: `Menghitung dan menyimpan leger untuk ${rankedCount} santri bernilai (${kitab.length} kitab)`,
      details: {
        kelas_id: kelasId,
        semester,
        total_santri: rankedCount,
        total_kitab: kitab.length,
      },
    })
  }

  revalidatePath('/dashboard/akademik/leger')
  revalidatePath('/dashboard/laporan/rapor')
  return { success: true, count: rankedCount }
}
