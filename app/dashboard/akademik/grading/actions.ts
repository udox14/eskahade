'use server'

import { query, execute, batch } from '@/lib/db'
import { getCachedMarhalahList } from '@/lib/cache/master'
import { getSession, hasAnyRole } from '@/lib/auth/session'
import { getOwnKelasIds } from '@/lib/akademik/guru-access'
import { assertCrud } from '@/lib/auth/crud'
import { actorFromSession, logActivity } from '@/lib/activity-log'
import { normalizeGrade, gradeLabel, type Grade } from '@/lib/akademik/grade'
import { revalidatePath } from 'next/cache'

const FITUR_HREF = '/dashboard/akademik/grading'
const SQL_VAR_CHUNK = 90

// Guard: pastikan semua kelasId yang dikirim adalah milik user (guru/wali_kelas).
// null dari getOwnKelasIds berarti unrestricted (admin/sekpen/akademik) => lulus.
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

function naturalCompare(a: string, b: string) {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

export async function getMarhalahList() {
  return getCachedMarhalahList()
}

export type GradingKelasStat = {
  kelas_id: string
  nama_kelas: string
  total_santri: number
  grade_a: number
  grade_b: number
  grade_c: number
  sudah_grading: number
  belum_grading: number
}

export async function getStatistikGradingMarhalah(marhalahId: string): Promise<GradingKelasStat[]> {
  if (!marhalahId) return []

  const session = await getSession()
  const own = await getOwnKelasIds(session, { activeOnly: true })

  const rows = await query<any>(`
    SELECT
      k.id AS kelas_id,
      k.nama_kelas,
      COUNT(s.id) AS total_santri,
      COALESCE(SUM(CASE
        WHEN s.id IS NOT NULL
         AND (UPPER(TRIM(COALESCE(rp.grade_lanjutan, ''))) = 'A'
          OR UPPER(COALESCE(rp.grade_lanjutan, '')) LIKE '%GRADE A%')
        THEN 1 ELSE 0 END), 0) AS grade_a,
      COALESCE(SUM(CASE
        WHEN s.id IS NOT NULL
         AND (UPPER(TRIM(COALESCE(rp.grade_lanjutan, ''))) = 'B'
          OR UPPER(COALESCE(rp.grade_lanjutan, '')) LIKE '%GRADE B%')
        THEN 1 ELSE 0 END), 0) AS grade_b,
      COALESCE(SUM(CASE
        WHEN s.id IS NOT NULL
         AND (UPPER(TRIM(COALESCE(rp.grade_lanjutan, ''))) = 'C'
          OR UPPER(COALESCE(rp.grade_lanjutan, '')) LIKE '%GRADE C%')
        THEN 1 ELSE 0 END), 0) AS grade_c
    FROM kelas k
    JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id AND ta.is_active = 1
    LEFT JOIN riwayat_pendidikan rp
      ON rp.kelas_id = k.id
     AND rp.status_riwayat = 'aktif'
    LEFT JOIN santri s
      ON s.id = rp.santri_id
     AND s.status_global = 'aktif'
    WHERE k.marhalah_id = ?
    GROUP BY k.id, k.nama_kelas
  `, [marhalahId])

  return rows
    .filter((row: any) => own === null || own.includes(String(row.kelas_id)))
    .map((row: any) => {
      const gradeA = Number(row.grade_a || 0)
      const gradeB = Number(row.grade_b || 0)
      const gradeC = Number(row.grade_c || 0)
      const total = Number(row.total_santri || 0)
      const sudah = gradeA + gradeB + gradeC
      return {
        kelas_id: row.kelas_id,
        nama_kelas: row.nama_kelas,
        total_santri: total,
        grade_a: gradeA,
        grade_b: gradeB,
        grade_c: gradeC,
        sudah_grading: sudah,
        belum_grading: Math.max(total - sudah, 0),
      }
    })
    .sort((a, b) => naturalCompare(a.nama_kelas, b.nama_kelas))
}

export async function getKelasList() {
  const session = await getSession()
  if (!session) return []

  let sql = `
    SELECT k.id, k.nama_kelas, m.nama AS marhalah_nama
    FROM kelas k
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id AND ta.is_active = 1
  `
  const params: any[] = []

  // Admin/Sekpen/Akademik = akses semua kelas,
  // Guru/Wali kelas = hanya kelas yang diajar / kelas walinya
  const ownIds = await getOwnKelasIds(session, { activeOnly: true })
  if (ownIds !== null) {
    if (ownIds.length === 0) return []
    sql += ` WHERE k.id IN (${ownIds.map(() => '?').join(',')})`
    params.push(...ownIds)
  }

  sql += ' ORDER BY k.nama_kelas'
  return query<any>(sql, params)
}

export async function getDataGrading(kelasId: string) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const listSantri = await query<any>(`
    SELECT rp.id, rp.grade_lanjutan, s.nama_lengkap, s.nis
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif'
      AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [kelasId])

  if (!listSantri.length) return []

  const riwayatIds = listSantri.map((s: any) => s.id)
  const ph = riwayatIds.map(() => '?').join(',')

  // Rekomendasi grading berdasarkan nilai kitab berlabel Ilmu Alat (Nahwu / Sharaf),
  // mendukung baik data baru (kitab_id) maupun data historis (mapel_id).
  const listNilai = await query<any>(`
    SELECT na.riwayat_pendidikan_id, na.kitab_id, na.mapel_id, na.nilai, na.semester
    FROM nilai_akademik na
    LEFT JOIN kitab kt ON kt.id = na.kitab_id
    LEFT JOIN mapel mp ON mp.id = COALESCE(kt.mapel_id, na.mapel_id)
    WHERE na.riwayat_pendidikan_id IN (${ph})
      AND (
        LOWER(COALESCE(mp.nama, '')) LIKE '%nahwu%'
        OR LOWER(COALESCE(mp.nama, '')) LIKE '%sharaf%'
        OR LOWER(COALESCE(mp.nama, '')) LIKE '%shorof%'
      )
  `, riwayatIds)

  return listSantri.map((s: any) => {
    const myGrades = listNilai.filter((n: any) => n.riwayat_pendidikan_id === s.id)
    let totalNilai = 0, countNilai = 0
    myGrades.forEach((n: any) => {
      if (n.nilai !== null && n.nilai !== undefined) { totalNilai += Number(n.nilai); countNilai++ }
    })
    const rata = countNilai > 0 ? totalNilai / countNilai : 0
    const rekomendasi = rata >= 70 ? 'Grade A' : rata >= 50 ? 'Grade B' : countNilai === 0 ? '-' : 'Grade C'

    return {
      riwayat_id: s.id,
      nis: s.nis,
      nama: s.nama_lengkap,
      rata_rata: Number(rata.toFixed(1)),
      jumlah_komponen_nilai: countNilai,
      rekomendasi,
      grade_final: s.grade_lanjutan || (rekomendasi !== '-' ? rekomendasi : 'Grade C'),
    }
  })
}

// ── View Sekpen: 3 kolom A/B/C, simpan per-item (bukan batch) ──

export type GradingSekpenItem = {
  riwayat_id: string
  santri_id: string
  nis: string
  nama: string
  grade: Grade | null
  urutan: number | null
}

// Kolom grade_urutan menyimpan urutan manual santri dalam kolom grade (kecil = atas).
let gradeUrutanReady = false
async function ensureGradeUrutanColumn() {
  if (gradeUrutanReady) return
  try {
    await execute('ALTER TABLE riwayat_pendidikan ADD COLUMN grade_urutan INTEGER')
  } catch (error: any) {
    if (!String(error?.message || '').toLowerCase().includes('duplicate column name')) throw error
  }
  gradeUrutanReady = true
}

export async function getGradingSekpen(kelasId: string): Promise<GradingSekpenItem[]> {
  if (!kelasId) return []
  if (!(await assertKelasAccess([kelasId]))) return []
  await ensureGradeUrutanColumn()
  const rows = await query<any>(`
    SELECT rp.id AS riwayat_id, rp.grade_lanjutan, rp.grade_urutan,
           s.id AS santri_id, s.nis, s.nama_lengkap
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif'
      AND s.status_global = 'aktif'
    ORDER BY (rp.grade_urutan IS NULL), rp.grade_urutan, s.nama_lengkap
  `, [kelasId])

  return rows.map((r: any) => ({
    riwayat_id: r.riwayat_id,
    santri_id: r.santri_id,
    nis: r.nis,
    nama: r.nama_lengkap,
    grade: normalizeGrade(r.grade_lanjutan),
    urutan: r.grade_urutan ?? null,
  }))
}

// Masukkan banyak santri (mis. "sisa yang belum") ke satu grade sekaligus.
export async function setGradeBanyak(riwayatIds: string[], grade: Grade) {
  const session = await assertCrud(FITUR_HREF, 'update')
  if ('error' in session) return { error: session.error }
  if (!hasAnyRole(session, ['admin', 'sekpen'])) return { error: 'Khusus sekpen.' }
  await ensureGradeUrutanColumn()
  const ids = (riwayatIds || []).filter(Boolean)
  if (ids.length === 0) return { error: 'Tidak ada santri.' }

  const value = gradeLabel(grade)
  try {
    const CHUNK = 200
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK)
      const ph = chunk.map(() => '?').join(',')
      await execute(`UPDATE riwayat_pendidikan SET grade_lanjutan = ? WHERE id IN (${ph})`, [value, ...chunk])
    }
  } catch {
    return { error: 'Gagal menyimpan grade.' }
  }

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_grading',
    action: 'update',
    fiturHref: FITUR_HREF,
    logKind: 'update',
    entityType: 'grading_sekpen_massal',
    entityId: 'sisa',
    entityLabel: value,
    summary: `Sekpen memasukkan ${ids.length} santri ke ${value}`,
    details: { count: ids.length, grade: value },
  })

  revalidatePath(FITUR_HREF)
  return { success: true, count: ids.length }
}

// Simpan urutan manual santri dalam satu kolom grade (orderedIds urut atas->bawah).
export async function simpanUrutanGrade(orderedIds: string[]) {
  const session = await assertCrud(FITUR_HREF, 'update')
  if ('error' in session) return { error: session.error }
  if (!hasAnyRole(session, ['admin', 'sekpen'])) return { error: 'Khusus sekpen.' }
  await ensureGradeUrutanColumn()
  const ids = (orderedIds || []).filter(Boolean)
  if (ids.length === 0) return { success: true }

  try {
    await batch(ids.map((id, idx) => ({
      sql: 'UPDATE riwayat_pendidikan SET grade_urutan = ? WHERE id = ?',
      params: [idx, id],
    })))
  } catch {
    return { error: 'Gagal menyimpan urutan.' }
  }

  revalidatePath(FITUR_HREF)
  return { success: true }
}

// Simpan grade satu santri seketika (override vonis wali kelas). Eksklusif admin/sekpen.
// grade null = hapus grade (santri kembali ke kolom "belum").
export async function setGradeSantri(riwayatId: string, grade: Grade | null) {
  const session = await assertCrud(FITUR_HREF, 'update')
  if ('error' in session) return { error: session.error }
  if (!hasAnyRole(session, ['admin', 'sekpen'])) return { error: 'Khusus sekpen.' }
  if (!riwayatId) return { error: 'Data tidak valid.' }
  await ensureGradeUrutanColumn()

  const value = grade ? gradeLabel(grade) : null
  try {
    await execute(
      'UPDATE riwayat_pendidikan SET grade_lanjutan = ?, grade_urutan = CASE WHEN ? IS NULL THEN NULL ELSE grade_urutan END WHERE id = ?',
      [value, value, riwayatId]
    )
  } catch {
    return { error: 'Gagal menyimpan grade.' }
  }

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_grading',
    action: 'update',
    fiturHref: FITUR_HREF,
    logKind: 'update',
    entityType: 'grading_sekpen',
    entityId: riwayatId,
    entityLabel: value || 'kosong',
    summary: `Sekpen mengatur grade santri menjadi ${value || 'kosong'}`,
    details: { riwayat_id: riwayatId, grade: value },
  })

  revalidatePath(FITUR_HREF)
  return { success: true }
}

export async function simpanGradingBatch(payload: { riwayat_id: string; grade: string }[]) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (payload.length === 0) return { success: true }
  if (!(await assertRiwayatAccess(payload.map(item => item.riwayat_id)))) {
    return { error: 'Akses kelas ditolak.' }
  }

  for (const item of payload) {
    await execute(
      'UPDATE riwayat_pendidikan SET grade_lanjutan = ? WHERE id = ?',
      [item.grade, item.riwayat_id]
    )
  }

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_grading',
    action: 'update',
    fiturHref: '/dashboard/akademik/grading',
    logKind: 'update',
    entityType: 'grading_batch',
    entityId: 'grading-batch',
    entityLabel: 'Grading lanjutan',
    summary: `Menyimpan grading lanjutan untuk ${payload.length} santri`,
    details: {
      total_santri: payload.length,
      grades: Array.from(new Set(payload.map((item) => item.grade))).slice(0, 10),
    },
  })

  revalidatePath('/dashboard/akademik/grading')
  return { success: true, count: payload.length }
}
