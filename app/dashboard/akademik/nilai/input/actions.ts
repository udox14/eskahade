'use server'

import { query, execute, batch, generateId } from '@/lib/db'
import { getSession } from '@/lib/auth/session'
import { getOwnKelasIds } from '@/lib/akademik/guru-access'
import { actorFromSession, logActivity } from '@/lib/activity-log'
import { revalidatePath } from 'next/cache'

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

/** 
 * Ambil data referensi (Mapel & Kelas)
 * Admin/Sekpen/Akademik = semua kelas. Guru/wali_kelas = hanya kelasnya.
 */
export async function getReferensiData() {
  try {
    const session = await getSession()
    if (!session) return { mapel: [], kelas: [], marhalah: [] }

    // ── Mapel
    const mapel = await query<any>('SELECT id, nama FROM mapel WHERE aktif = 1 ORDER BY nama')

    // ── Marhalah
    const marhalah = await query<any>('SELECT id, nama FROM marhalah ORDER BY urutan')

    // ── Kelas ──
    const ownIds = await getOwnKelasIds(session, { activeOnly: true })

    let kelas: any[]
    if (ownIds === null) {
      kelas = await query<any>(`
        SELECT k.id, k.nama_kelas, k.marhalah_id, m.nama AS marhalah_nama
        FROM kelas k
        LEFT JOIN marhalah m ON m.id = k.marhalah_id
        JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id AND ta.is_active = 1
        ORDER BY k.nama_kelas
      `)
    } else if (ownIds.length > 0) {
      const ph = ownIds.map(() => '?').join(',')
      kelas = await query<any>(`
        SELECT k.id, k.nama_kelas, k.marhalah_id, m.nama AS marhalah_nama
        FROM kelas k
        LEFT JOIN marhalah m ON m.id = k.marhalah_id
        JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id AND ta.is_active = 1
        WHERE k.id IN (${ph})
        ORDER BY k.nama_kelas
      `, ownIds)
    } else {
      kelas = []
    }

    return { mapel, kelas, marhalah }
  } catch (err: any) {
    return { mapel: [], kelas: [], marhalah: [], error: err?.message || String(err) }
  }
}

export async function getDataSantriPerKelas(kelasId: string) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const data = await query<any>(`
    SELECT rp.id, s.nis, s.nama_lengkap
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [kelasId])

  return data.map((d: any) => ({
    riwayat_id: d.id,
    nis: d.nis,
    nama: d.nama_lengkap,
  }))
}

// ─── NILAI AKADEMIK ─────────────────────────────────────────────────────────

export async function getDataNilaiPerMapel(kelasId: string, mapelId: number, semester: number) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const rows = await query<any>(`
    SELECT rp.id AS riwayat_id, s.nis, s.nama_lengkap, na.nilai
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    LEFT JOIN nilai_akademik na ON na.riwayat_pendidikan_id = rp.id
         AND na.mapel_id = ? AND na.semester = ?
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [mapelId, semester, kelasId])

  return rows.map((r: any) => ({
    riwayat_id: r.riwayat_id,
    nis: r.nis,
    nama: r.nama_lengkap,
    nilai: r.nilai ?? ''
  }))
}

export async function getJudulKitabNilai(kelasId: string, mapelId: number) {
  if (!(await assertKelasAccess([kelasId]))) return ''
  const row = await query<any>(`
    SELECT GROUP_CONCAT(nama_kitab, ', ') AS nama_kitab
    FROM (
      SELECT DISTINCT kt.nama_kitab
      FROM kelas k
      JOIN kitab kt ON kt.marhalah_id = k.marhalah_id
        AND kt.tahun_ajaran_id = k.tahun_ajaran_id
        AND kt.mapel_id = ?
      WHERE k.id = ?
      ORDER BY kt.nama_kitab
    )
  `, [mapelId, kelasId])

  return String(row[0]?.nama_kitab ?? '').trim()
}

export async function simpanNilaiPerMapel(
  semester: number,
  mapelId: number,
  data: { riwayat_id: string; nilai: number | '' | null | undefined }[]
) {
  const session = await getSession()
  if (!data.length) return { error: 'Tidak ada data.' }
  if (!(await assertRiwayatAccess(data.map(item => item.riwayat_id)))) return { error: 'Akses kelas ditolak.' }

  const cleanData = data.map(item => ({
    riwayat_id: item.riwayat_id,
    nilai: item.nilai === '' || item.nilai === null || item.nilai === undefined ? null : Number(item.nilai),
  }))

  await batch(cleanData.map(item => ({
    sql: `INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, kitab_id, mapel_id, semester, nilai)
          VALUES (?, ?, NULL, ?, ?, ?)
          ON CONFLICT(riwayat_pendidikan_id, mapel_id, semester) WHERE kitab_id IS NULL AND mapel_id IS NOT NULL
          DO UPDATE SET nilai = excluded.nilai`,
    params: [generateId(), item.riwayat_id, mapelId, semester, item.nilai],
  })))

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_input',
    action: 'update',
    fiturHref: '/dashboard/akademik/nilai/input',
    logKind: 'update',
    entityType: 'nilai_mapel_batch',
    entityId: `${mapelId}:${semester}`,
    entityLabel: `Nilai mapel ${mapelId}`,
    summary: `Menyimpan nilai mapel untuk ${cleanData.length} santri`,
    details: {
      mapel_id: mapelId,
      semester,
      total_santri: cleanData.length,
    },
  })

  revalidatePath('/dashboard/akademik/nilai')
  return { success: true, count: data.length }
}

export async function simpanNilaiExcelMenyeluruh(
  kelasId: string,
  semester: number,
  dataNilai: any[],
  listMapel: { id: number; nama: string }[]
) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!(await assertKelasAccess([kelasId]))) return { error: 'Akses kelas ditolak.' }
  const dataSantri = await getDataSantriPerKelas(kelasId)
  const mapNisToId = new Map<string, string>()
  dataSantri.forEach((s: any) => mapNisToId.set(String(s.nis).trim(), s.riwayat_id))

  const mapMapel = new Map<string, number>()
  listMapel.forEach(m => mapMapel.set(m.nama.toUpperCase().trim(), m.id))

  const toUpsertAkademik: any[] = []
  const toUpsertAkhlak: any[] = []
  const toUpsertRanking: any[] = []
  const errors: string[] = []

  dataNilai.forEach((row, idx) => {
    const baris = idx + 2
    const nis = String(row['NIS'] || row['nis'] || '').trim()
    const riwayatId = mapNisToId.get(nis)
    if (!riwayatId) { errors.push(`Baris ${baris}: NIS '${nis}' tidak ditemukan.`); return }

    Object.keys(row).forEach(key => {
      const namaKolom = key.toUpperCase().trim()
      const mapelId = mapMapel.get(namaKolom)
      if (mapelId) {
        const val = Number(row[key])
        if (!isNaN(val) && val >= 0 && val <= 100) {
          toUpsertAkademik.push({ riwayatId, mapelId, semester, nilai: val })
        }
      }
    })

    const getVal = (col: string) => {
      const v = Number(row[col] || row[col.toLowerCase()])
      return isNaN(v) ? 80 : Math.min(100, Math.max(0, v))
    }

    if (row['KEDISIPLINAN'] !== undefined || row['IBADAH'] !== undefined) {
      toUpsertAkhlak.push({
        riwayatId,
        semester,
        kedisiplinan: getVal('KEDISIPLINAN'),
        kebersihan:   getVal('KEBERSIHAN'),
        kesopanan:    getVal('KESOPANAN'),
        ibadah:       getVal('IBADAH'),
        kemandirian:  getVal('KEMANDIRIAN'),
      })
    }

    const catatan = String(row['CATATAN WALI KELAS'] || row['catatan_wali_kelas'] || '').trim()
    if (catatan) {
      toUpsertRanking.push({ riwayatId, semester, catatan })
    }
  })

  if (errors.length > 0) return { error: `Ditemukan masalah:\n${errors.slice(0, 5).join('\n')}` }

  const batches = []
  if (toUpsertAkademik.length > 0) {
    batches.push(...toUpsertAkademik.map(item => ({
      sql: `INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, mapel_id, semester, nilai)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(riwayat_pendidikan_id, mapel_id, semester) DO UPDATE SET nilai = excluded.nilai`,
      params: [generateId(), item.riwayatId, item.mapelId, item.semester, item.nilai],
    })))
  }
  if (toUpsertAkhlak.length > 0) {
    batches.push(...toUpsertAkhlak.map(item => ({
      sql: `INSERT INTO nilai_akhlak (id, riwayat_pendidikan_id, semester, kedisiplinan, kebersihan, kesopanan, ibadah, kemandirian)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET
              kedisiplinan = excluded.kedisiplinan, kebersihan = excluded.kebersihan,
              kesopanan = excluded.kesopanan, ibadah = excluded.ibadah, kemandirian = excluded.kemandirian`,
      params: [generateId(), item.riwayatId, item.semester, item.kedisiplinan, item.kebersihan, item.kesopanan, item.ibadah, item.kemandirian],
    })))
  }

  if (toUpsertRanking.length > 0) {
    for (const item of toUpsertRanking) {
      await execute(`
        INSERT INTO ranking (id, riwayat_pendidikan_id, semester, catatan_wali_kelas)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET catatan_wali_kelas = excluded.catatan_wali_kelas
      `, [generateId(), item.riwayatId, item.semester, item.catatan])
    }
  }

  if (batches.length > 0) await batch(batches)

  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_input',
    action: 'update',
    fiturHref: '/dashboard/akademik/nilai/input',
    logKind: 'update',
    entityType: 'nilai_import_batch',
    entityId: `${kelasId}:${semester}`,
    entityLabel: 'Import nilai menyeluruh',
    summary: `Import nilai menyeluruh untuk ${dataNilai.length} baris`,
    details: {
      kelas_id: kelasId,
      semester,
      total_rows: dataNilai.length,
      nilai_akademik: toUpsertAkademik.length,
      nilai_kepribadian: toUpsertAkhlak.length,
      catatan_wali: toUpsertRanking.length,
      mapel_count: listMapel.length,
    },
  })

  revalidatePath('/dashboard/akademik/nilai')
  revalidatePath('/dashboard/laporan/rapor')
  
  return { success: true }
}

// ─── NILAI KEPRIBADIAN ──────────────────────────────────────────────────────

export async function getDataKepribadian(kelasId: string, semester: number) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const rows = await query<any>(`
    SELECT rp.id AS riwayat_id, s.nis, s.nama_lengkap,
           na.kedisiplinan, na.kebersihan, na.kesopanan, na.ibadah, na.kemandirian
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    LEFT JOIN nilai_akhlak na ON na.riwayat_pendidikan_id = rp.id AND na.semester = ?
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [semester, kelasId])

  return rows.map((r: any) => ({
    riwayat_id:   r.riwayat_id,
    nis:          r.nis,
    nama:         r.nama_lengkap,
    kedisiplinan: r.kedisiplinan ?? 80,
    kebersihan:   r.kebersihan  ?? 80,
    kesopanan:    r.kesopanan   ?? 80,
    ibadah:       r.ibadah      ?? 80,
    kemandirian:  r.kemandirian ?? 80,
  }))
}


export async function simpanKepribadian(semester: number, data: any[]) {
  const session = await getSession()
  if (!data.length) return { error: 'Tidak ada data.' }
  if (!(await assertRiwayatAccess(data.map(item => item.riwayat_id)))) return { error: 'Akses kelas ditolak.' }
  await batch(data.map(item => ({
    sql: `INSERT INTO nilai_akhlak (id, riwayat_pendidikan_id, semester, kedisiplinan, kebersihan, kesopanan, ibadah, kemandirian)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET
            kedisiplinan = excluded.kedisiplinan, kebersihan = excluded.kebersihan,
            kesopanan = excluded.kesopanan, ibadah = excluded.ibadah, kemandirian = excluded.kemandirian`,
    params: [generateId(), item.riwayat_id, semester, item.kedisiplinan, item.kebersihan, item.kesopanan, item.ibadah, item.kemandirian],
  })))
  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_input',
    action: 'update',
    fiturHref: '/dashboard/akademik/nilai/input',
    logKind: 'update',
    entityType: 'nilai_kepribadian_batch',
    entityId: `kepribadian:${semester}`,
    entityLabel: 'Nilai kepribadian',
    summary: `Menyimpan nilai kepribadian untuk ${data.length} santri`,
    details: {
      semester,
      total_santri: data.length,
    },
  })
  revalidatePath('/dashboard/laporan/rapor')
  return { success: true }
}

// ─── CATATAN WALI KELAS ─────────────────────────────────────────────────────

export async function getDataCatatanWali(kelasId: string, semester: number) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const rows = await query<any>(`
    SELECT rp.id AS riwayat_id, s.nis, s.nama_lengkap, r.catatan_wali_kelas
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    LEFT JOIN ranking r ON r.riwayat_pendidikan_id = rp.id AND r.semester = ?
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [semester, kelasId])

  return rows.map((r: any) => ({
    riwayat_id: r.riwayat_id,
    nis: r.nis,
    nama: r.nama_lengkap,
    catatan_wali_kelas: r.catatan_wali_kelas ?? '',
  }))
}

export async function simpanCatatanWali(semester: number, data: { riwayat_id: string; catatan: string }[]) {
  const session = await getSession()
  if (!data.length) return { error: 'Tidak ada data.' }
  if (!(await assertRiwayatAccess(data.map(item => item.riwayat_id)))) return { error: 'Akses kelas ditolak.' }
  for (const item of data) {
    await execute(`
      INSERT INTO ranking (id, riwayat_pendidikan_id, semester, catatan_wali_kelas)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(riwayat_pendidikan_id, semester) DO UPDATE SET catatan_wali_kelas = excluded.catatan_wali_kelas
    `, [generateId(), item.riwayat_id, semester, item.catatan])
  }
  await logActivity({
    actor: actorFromSession(session),
    module: 'akademik_nilai_input',
    action: 'update',
    fiturHref: '/dashboard/akademik/nilai/input',
    logKind: 'update',
    entityType: 'catatan_wali_batch',
    entityId: `catatan:${semester}`,
    entityLabel: 'Catatan wali kelas',
    summary: `Menyimpan catatan wali kelas untuk ${data.length} santri`,
    details: {
      semester,
      total_santri: data.length,
    },
  })
  revalidatePath('/dashboard/laporan/rapor')
  return { success: true }
}
