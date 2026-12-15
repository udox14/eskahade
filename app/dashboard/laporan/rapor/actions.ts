'use server'

import { batch, execute, query, queryOne } from '@/lib/db'
import { getCachedTahunAjaranAktif } from '@/lib/cache/master'
import { getSession, hasAnyRole } from '@/lib/auth/session'
import { getOwnKelasIds } from '@/lib/akademik/guru-access'
import { actorFromSession, diffWhitelistedFields, logActivity } from '@/lib/activity-log'
import { revalidatePath } from 'next/cache'
import { ensureGuruKitabSchema } from '@/lib/akademik/guru-kitab'
import {
  hitungRingkasanSiswa,
  type LegerKelasMeta,
  type LegerKitabCol,
  type LegerSiswaRow,
} from '@/lib/akademik/leger-utils'
import {
  scoreToKepribadianCode,
  scoreToKepribadianDescription,
} from '@/lib/akademik/kepribadian'

type TahunAjaranSqlRow = {
  id: number
  nama: string
  is_active: number
}

type RaporKelasLookupSqlRow = {
  marhalah_id: number | null
  tahun_ajaran_id: number | null
}

type RaporKitabSqlRow = {
  id: number
  mapel_id: number | null
  nama_kitab: string | null
  label_mapel: string | null
}

type DaftarSantriSqlRow = {
  riwayat_id: string
  santri_id: string
  nama_lengkap: string | null
  nis: string | null
  kelas_id: string
  nama_kelas: string | null
  marhalah_id: number | null
  marhalah_nama: string | null
}

type NilaiAkademikKitabSqlRow = {
  riwayat_pendidikan_id: string
  kitab_id: number | null
  nilai: number
}

type RaporSantriSqlRow = {
  id: string
  santri_id: string
  grade_lanjutan: string | null
  nama_lengkap: string | null
  nis: string | null
  nama_ayah: string | null
  kelas_id: string
  nama_kelas: string | null
  marhalah_id: number | null
  marhalah_nama: string | null
  marhalah_urutan: number | null
  wali_kelas_nama: string | null
  ranking_kelas: number | null
  predikat: string | null
  rata_rata: number | null
  jumlah_nilai: number | null
  catatan_wali_kelas: string | null
}

type MarhalahOrderSqlRow = {
  nama: string
  urutan: number
}

type AbsensiAggSqlRow = {
  riwayat_pendidikan_id: string
  total_sakit: number | null
  total_izin: number | null
  total_alfa: number | null
}

type NilaiAkhlakSqlRow = {
  riwayat_pendidikan_id: string
  kedisiplinan: number | null
  kebersihan: number | null
  kesopanan: number | null
  ibadah: number | null
  kemandirian: number | null
}

type IdentitasSqlRow = {
  riwayat_id: string
  santri_id: string
  nama_lengkap: string | null
  nis: string | null
  nik: string | null
  tempat_lahir: string | null
  tanggal_lahir: string | null
  jenis_kelamin: string | null
  nama_ayah: string | null
  nama_ibu: string | null
  alamat: string | null
  alamat_lengkap: string | null
  kecamatan: string | null
  kab_kota: string | null
  provinsi: string | null
  asrama: string | null
  kamar: string | null
  tahun_masuk: number | null
  no_wa_ortu: string | null
  nama_kelas: string | null
  tahun_ajaran: string | null
}

type IdentitasEditSqlRow = {
  riwayat_id: string
  kelas_id: string
  santri_id: string
  wali_kelas_id: string | null
  nama_kelas: string | null
  tahun_ajaran: string | null
  nama_lengkap: string | null
  nis: string | null
  nik: string | null
  tempat_lahir: string | null
  tanggal_lahir: string | null
  jenis_kelamin: string | null
  nama_ayah: string | null
  nama_ibu: string | null
  no_wa_ortu: string | null
  alamat: string | null
  alamat_lengkap: string | null
  kecamatan: string | null
  kab_kota: string | null
  provinsi: string | null
  asrama: string | null
  kamar: string | null
  tahun_masuk: number | null
}

type LegerKelasSqlRow = {
  id: string
  nama_kelas: string | null
  marhalah_nama: string | null
  tahun_ajaran_nama: string | null
  wali_kelas_nama: string | null
}

type LegerSiswaSqlRow = {
  riwayat_id: string
  nis: string | null
  nama_lengkap: string | null
  ranking_kelas: number | null
  predikat: string | null
}

type AppSettingRow = {
  key: string
  value: string
}

type WaliKelasJoinRow = {
  wali_kelas_id: string | null
  wali_nama: string | null
}

type TtdWaliSqlRow = {
  ttd_url: string | null
  pos_x: number | null
  pos_y: number | null
  width: number | null
}

type KelasSimpleSqlRow = {
  id: string
  nama_kelas: string
}

export async function getTahunAjaranList() {
  return query<TahunAjaranSqlRow>('SELECT id, nama, is_active FROM tahun_ajaran ORDER BY id DESC')
}

// Guard: pastikan semua kelasId yang dikirim adalah milik user (guru/wali_kelas).
// null dari getOwnKelasIds berarti unrestricted (admin/sekpen/akademik) => lulus.
async function assertKelasAccess(kelasIds: string[]): Promise<boolean> {
  const session = await getSession()
  if (!session || !kelasIds.length) return false
  const own = await getOwnKelasIds(session)
  if (own === null) return true
  return kelasIds.every(id => own.includes(String(id)))
}

// D1 batasi maksimal 100 bound parameter per query. Pecah IN (...) jadi chunk
// agar kelas dengan banyak santri tidak kena "too many SQL variables".
const SQL_VAR_CHUNK = 90

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

// Jalankan query ber-IN secara chunk lalu gabung hasilnya.
// build(ph, ids) mengembalikan { sql, params } untuk satu chunk.
async function queryChunkedByIds<T = Record<string, unknown>>(
  ids: string[],
  build: (ph: string, ids: string[]) => { sql: string; params: unknown[] }
): Promise<T[]> {
  if (!ids.length) return []
  const out: T[] = []
  for (const part of chunk(ids, SQL_VAR_CHUNK)) {
    const ph = part.map(() => '?').join(',')
    const { sql, params } = build(ph, part)
    out.push(...await query<T>(sql, params))
  }
  return out
}

type RaporKitab = {
  id: string
  kitab_id: number
  mapel_id: number | null
  nama_kitab: string
  label_mapel: string
}

// Strict: hanya tampilkan kitab aktif yang memang di-assign di Pembagian Kitab Guru
// untuk kelas & marhalah tersebut pada tahun ajaran terkait.
async function getRaporKitab(kelasId: string, marhalahId?: string | number | null): Promise<RaporKitab[]> {
  await ensureGuruKitabSchema()
  const kelas = await queryOne<RaporKelasLookupSqlRow>(
    `SELECT k.marhalah_id, k.tahun_ajaran_id
     FROM kelas k
     WHERE k.id = ? LIMIT 1`,
    [kelasId]
  )
  const tahunAjaranIdKelas = kelas?.tahun_ajaran_id ?? null
  const effMarhalahId = marhalahId ?? kelas?.marhalah_id ?? null
  if (!tahunAjaranIdKelas) return []

  const assigned = await query<RaporKitabSqlRow>(`
    SELECT DISTINCT kt.id, kt.mapel_id, kt.nama_kitab, COALESCE(mp.nama, '-') AS label_mapel
    FROM guru_kitab_assignment a
    JOIN kitab kt ON kt.id = a.kitab_id
    LEFT JOIN mapel mp ON mp.id = kt.mapel_id
    WHERE a.kelas_id = ?
      AND a.tahun_ajaran_id = ?
      AND a.is_active = 1
      AND (? IS NULL OR kt.marhalah_id = ?)
    ORDER BY label_mapel ASC, kt.nama_kitab ASC
  `, [kelasId, tahunAjaranIdKelas, effMarhalahId, effMarhalahId])

  return assigned.map(k => ({
    id: String(k.id),
    kitab_id: Number(k.id),
    mapel_id: k.mapel_id != null ? Number(k.mapel_id) : null,
    nama_kitab: k.nama_kitab || '-',
    label_mapel: k.label_mapel || '-',
  }))
}

export async function getDaftarCetakRapor(kelasId: string, semester: number) {
  if (!(await assertKelasAccess([kelasId]))) return { kitab: [], siswa: [] }
  const listSantri = await query<DaftarSantriSqlRow>(`
    SELECT rp.id AS riwayat_id, rp.santri_id,
           s.nama_lengkap, s.nis,
           k.id AS kelas_id, k.nama_kelas,
           m.id AS marhalah_id, m.nama AS marhalah_nama
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    JOIN kelas k ON k.id = rp.kelas_id
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [kelasId])

  if (!listSantri.length) return { kitab: [], siswa: [] }

  const kitab = await getRaporKitab(kelasId, listSantri[0]?.marhalah_id)
  const totalKitab = kitab.length
  const riwayatIds = listSantri.map(s => s.riwayat_id)
  const nilaiRows = await queryChunkedByIds<NilaiAkademikKitabSqlRow>(riwayatIds, (ph, ids) => ({
    sql: `
      SELECT riwayat_pendidikan_id, kitab_id, nilai
      FROM nilai_akademik
      WHERE riwayat_pendidikan_id IN (${ph})
        AND semester = ?
        AND kitab_id IS NOT NULL
        AND nilai IS NOT NULL
    `,
    params: [...ids, semester],
  }))

  const nilaiMap = new Map<string, number>()
  nilaiRows.forEach(n => {
    nilaiMap.set(`${n.riwayat_pendidikan_id}:${String(n.kitab_id)}`, Number(n.nilai))
  })

  return {
    kitab,
    siswa: listSantri.map(s => {
      const terisi = kitab.reduce((total, k) => total + (nilaiMap.has(`${s.riwayat_id}:${k.id}`) ? 1 : 0), 0)

      return {
        riwayat_id: s.riwayat_id,
        santri_id: s.santri_id,
        nis: s.nis || '-',
        nama: s.nama_lengkap || 'Tanpa Nama',
        kelas: {
          id: s.kelas_id,
          nama_kelas: s.nama_kelas,
          marhalah: { id: s.marhalah_id, nama: s.marhalah_nama },
        },
        status_nilai: {
          terisi,
          total: totalKitab,
          lengkap: totalKitab > 0 && terisi >= totalKitab,
        },
      }
    }),
  }
}

export async function getDataRapor(kelasId: string, semester: number) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const listSantri = await query<RaporSantriSqlRow>(`
    SELECT rp.id, rp.santri_id, rp.grade_lanjutan,
           s.nama_lengkap, s.nis, s.nama_ayah,
           k.id AS kelas_id, k.nama_kelas,
           m.id AS marhalah_id, m.nama AS marhalah_nama, m.urutan AS marhalah_urutan,
           u.full_name AS wali_kelas_nama,
           r.ranking_kelas, r.predikat, r.rata_rata, r.jumlah_nilai,
           r.catatan_wali_kelas
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    JOIN kelas k ON k.id = rp.kelas_id
    LEFT JOIN marhalah m ON m.id = k.marhalah_id
    LEFT JOIN users u ON u.id = k.wali_kelas_id
    LEFT JOIN ranking r ON r.riwayat_pendidikan_id = rp.id AND r.semester = ?
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [semester, kelasId])

  if (!listSantri.length) return []

  // Hitung total santri di kelas ini untuk info ranking
  const totalSantri = listSantri.length

  // "Naik Ke Marhalah": khusus semester genap diisi otomatis marhalah
  // berikutnya berdasarkan urutan. Marhalah terakhir => "Lulus".
  const marhalahList = await query<MarhalahOrderSqlRow>('SELECT nama, urutan FROM marhalah ORDER BY urutan ASC')
  const marhalahByUrutan = new Map<number, string>()
  let marhalahUrutanMax = 0
  marhalahList.forEach(m => {
    marhalahByUrutan.set(Number(m.urutan), m.nama)
    if (Number(m.urutan) > marhalahUrutanMax) marhalahUrutanMax = Number(m.urutan)
  })
  const hitungNaik = (urutan: number | null, gradeLanjutan: string | null) => {
    if (semester !== 2) return gradeLanjutan || '-'
    if (urutan == null) return gradeLanjutan || '-'
    if (urutan >= marhalahUrutanMax) return 'Lulus'
    return marhalahByUrutan.get(urutan + 1) || gradeLanjutan || '-'
  }

  const riwayatIds = listSantri.map(s => s.id)

  const nilaiAkademik = await queryChunkedByIds<NilaiAkademikKitabSqlRow>(riwayatIds, (ph, ids) => ({
    sql: `
      SELECT na.riwayat_pendidikan_id, na.kitab_id, na.nilai
      FROM nilai_akademik na
      WHERE na.riwayat_pendidikan_id IN (${ph})
        AND na.semester = ?
        AND na.kitab_id IS NOT NULL
        AND na.nilai IS NOT NULL
    `,
    params: [...ids, semester],
  }))

  const absensiAgg = await queryChunkedByIds<AbsensiAggSqlRow>(riwayatIds, (ph, ids) => ({
    sql: `
      SELECT
        riwayat_pendidikan_id,
        SUM(CASE WHEN shubuh  = 'S' THEN 1 ELSE 0 END) +
        SUM(CASE WHEN ashar   = 'S' THEN 1 ELSE 0 END) +
        SUM(CASE WHEN maghrib = 'S' THEN 1 ELSE 0 END) AS total_sakit,
        SUM(CASE WHEN shubuh  = 'I' THEN 1 ELSE 0 END) +
        SUM(CASE WHEN ashar   = 'I' THEN 1 ELSE 0 END) +
        SUM(CASE WHEN maghrib = 'I' THEN 1 ELSE 0 END) AS total_izin,
        SUM(CASE WHEN shubuh  = 'A' THEN 1 ELSE 0 END) +
        SUM(CASE WHEN ashar   = 'A' THEN 1 ELSE 0 END) +
        SUM(CASE WHEN maghrib = 'A' THEN 1 ELSE 0 END) AS total_alfa
      FROM absensi_harian
      WHERE riwayat_pendidikan_id IN (${ph})
      GROUP BY riwayat_pendidikan_id
    `,
    params: ids,
  }))

  // Build map untuk lookup O(1)
  const absenMap = new Map<string, { sakit: number; izin: number; alfa: number }>()
  absensiAgg.forEach(a => {
    absenMap.set(a.riwayat_pendidikan_id, {
      sakit: a.total_sakit ?? 0,
      izin:  a.total_izin  ?? 0,
      alfa:  a.total_alfa  ?? 0,
    })
  })

  const nilaiAkhlak = await queryChunkedByIds<NilaiAkhlakSqlRow>(riwayatIds, (ph, ids) => ({
    sql: `
      SELECT riwayat_pendidikan_id, kedisiplinan, kebersihan, kesopanan, ibadah, kemandirian
      FROM nilai_akhlak
      WHERE riwayat_pendidikan_id IN (${ph}) AND semester = ?
    `,
    params: [...ids, semester],
  }))

  const akhlakMap = new Map<string, { label: string; predikat: string }[]>()
  const predikatAkhlak = (score: unknown) => {
    const code = scoreToKepribadianCode(score)
    return `${code} - ${scoreToKepribadianDescription(score)}`
  }
  nilaiAkhlak.forEach(a => {
    akhlakMap.set(a.riwayat_pendidikan_id, [
      { label: 'Akhlak/Budi Pekerti', predikat: predikatAkhlak(a.kedisiplinan) },
      { label: 'Ketekunan Ibadah',    predikat: predikatAkhlak(a.ibadah) },
      { label: 'Kerapihan',           predikat: predikatAkhlak(a.kesopanan) },
      { label: 'Kebersihan',          predikat: predikatAkhlak(a.kebersihan) },
      { label: 'Kemandirian',         predikat: predikatAkhlak(a.kemandirian) },
    ])
  })

  const raporKitabAll = await getRaporKitab(kelasId, listSantri[0]?.marhalah_id)
  const assignedKeys = new Set(raporKitabAll.map(k => k.id))

  // Seluruh kitab ter-assign dari Pembagian Kitab Guru tampil di rapor
  // agar jumlah pembagi rata-rata sama persis dengan Leger Nilai Rapor.
  const raporKitab = [...raporKitabAll].sort((a, b) =>
    String(a.label_mapel).localeCompare(String(b.label_mapel), 'id-ID') ||
    String(a.nama_kitab).localeCompare(String(b.nama_kitab), 'id-ID')
  )

  // Hitung rata-rata kelas per kitab hanya untuk kitab ter-assign dan baris bernilai
  const kitabRataKelas: Record<string, number> = {}
  const kitabCount: Record<string, number> = {}
  nilaiAkademik.forEach(n => {
    const key = String(n.kitab_id)
    if (!assignedKeys.has(key)) return
    if (!kitabRataKelas[key]) {
      kitabRataKelas[key] = 0
      kitabCount[key] = 0
    }
    kitabRataKelas[key] += Number(n.nilai)
    kitabCount[key]++
  })
  Object.keys(kitabRataKelas).forEach(key => {
    kitabRataKelas[key] = kitabCount[key] > 0
      ? parseFloat((kitabRataKelas[key] / kitabCount[key]).toFixed(2))
      : 0
  })

  return listSantri.map(s => {
    const nilaiMap = new Map<string, NilaiAkademikKitabSqlRow>()
    nilaiAkademik.forEach(n => {
      if (n.riwayat_pendidikan_id !== s.id) return
      const key = String(n.kitab_id)
      if (assignedKeys.has(key)) nilaiMap.set(key, n)
    })
    const absen = absenMap.get(s.id) ?? { sakit: 0, izin: 0, alfa: 0 }

    return {
      id: s.id,
      santri_id: s.santri_id,
      santri: { nama_lengkap: s.nama_lengkap, nis: s.nis, nama_ayah: s.nama_ayah },
      kelas: {
        id: s.kelas_id,
        nama_kelas: s.nama_kelas,
        grade_lanjutan: s.grade_lanjutan || null,
        naik_marhalah: hitungNaik(s.marhalah_urutan ?? null, s.grade_lanjutan || null),
        marhalah: { id: s.marhalah_id, nama: s.marhalah_nama }
      },
      wali_kelas_nama: s.wali_kelas_nama || '..........................',
      ranking: {
        ranking_kelas: s.ranking_kelas ?? '-',
        total_santri: totalSantri,
        predikat: s.predikat ?? '-',
        rata_rata: s.rata_rata ?? 0,
        jumlah_nilai: s.jumlah_nilai ?? 0,
        catatan_wali_kelas: s.catatan_wali_kelas ?? '',
      },
      nilai: raporKitab.map((k) => {
        const n = nilaiMap.get(k.id)
        return {
          mapel: k.label_mapel || '-',
          kitab: k.nama_kitab || '-',
          angka: n ? Number(n.nilai) : null,
          rata_kelas: kitabRataKelas[k.id] ?? 0,
        }
      }),
      absen: { sakit: absen.sakit, izin: absen.izin, alfa: absen.alfa },
      kepribadian: akhlakMap.get(s.id) || [],
    }
  })
}

export async function getDataIdentitas(kelasId: string) {
  if (!(await assertKelasAccess([kelasId]))) return []
  const rows = await query<IdentitasSqlRow>(`
    SELECT rp.id AS riwayat_id, rp.santri_id,
           s.nama_lengkap, s.nis, s.nik, s.tempat_lahir, s.tanggal_lahir,
           s.jenis_kelamin, s.nama_ayah, s.nama_ibu, s.alamat, s.alamat_lengkap,
           s.kecamatan, s.kab_kota, s.provinsi, s.asrama, s.kamar, s.tahun_masuk,
           s.no_wa_ortu,
           k.nama_kelas, ta.nama AS tahun_ajaran
    FROM riwayat_pendidikan rp
    JOIN santri s ON s.id = rp.santri_id
    JOIN kelas k ON k.id = rp.kelas_id
    LEFT JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id
    WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    ORDER BY s.nama_lengkap
  `, [kelasId])

  return rows.map(s => ({
    riwayat_id: s.riwayat_id,
    santri_id: s.santri_id,
    nama_lengkap: s.nama_lengkap,
    nis: s.nis,
    nik: s.nik,
    tempat_lahir: s.tempat_lahir,
    tanggal_lahir: s.tanggal_lahir,
    jenis_kelamin: s.jenis_kelamin,
    nama_ayah: s.nama_ayah,
    nama_ibu: s.nama_ibu,
    alamat: s.alamat,
    alamat_lengkap: s.alamat_lengkap,
    kecamatan: s.kecamatan,
    kab_kota: s.kab_kota,
    provinsi: s.provinsi,
    asrama: s.asrama,
    kamar: s.kamar,
    tahun_masuk: s.tahun_masuk,
    no_wa_ortu: s.no_wa_ortu,
    kelas: s.nama_kelas,
    tahun_ajaran: s.tahun_ajaran,
  }))
}

type IdentitasForm = {
  riwayat_id: string
  santri_id: string
  nis: string
  nama_lengkap: string
  nik?: string | null
  tempat_lahir?: string | null
  tanggal_lahir?: string | null
  jenis_kelamin?: string | null
  nama_ayah?: string | null
  nama_ibu?: string | null
  no_wa_ortu?: string | null
  alamat?: string | null
  alamat_lengkap?: string | null
  kecamatan?: string | null
  kab_kota?: string | null
  provinsi?: string | null
  asrama?: string | null
  kamar?: string | null
  tahun_masuk?: string | number | null
}

function cleanText(value: unknown) {
  const text = String(value ?? '').trim()
  return text || null
}

function cleanYear(value: unknown) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const year = Number(text)
  if (!Number.isInteger(year) || year < 1900 || year > 2200) return NaN
  return year
}

export async function updateIdentitasSantriRapor(payload: IdentitasForm) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }

  const row = await queryOne<IdentitasEditSqlRow>(`
    SELECT rp.id AS riwayat_id, rp.kelas_id, rp.santri_id,
           k.wali_kelas_id, k.nama_kelas, ta.nama AS tahun_ajaran,
           s.nama_lengkap, s.nis, s.nik, s.tempat_lahir, s.tanggal_lahir,
           s.jenis_kelamin, s.nama_ayah, s.nama_ibu, s.no_wa_ortu,
           s.alamat, s.alamat_lengkap, s.kecamatan, s.kab_kota, s.provinsi,
           s.asrama, s.kamar, s.tahun_masuk
    FROM riwayat_pendidikan rp
    JOIN kelas k ON k.id = rp.kelas_id
    LEFT JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id
    JOIN santri s ON s.id = rp.santri_id
    WHERE rp.id = ? AND rp.santri_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
    LIMIT 1
  `, [payload.riwayat_id, payload.santri_id])

  if (!row) return { error: 'Data santri aktif tidak ditemukan.' }

  if (!(await assertKelasAccess([row.kelas_id]))) {
    return { error: 'Anda tidak punya akses mengedit identitas santri ini.' }
  }

  const nis = String(payload.nis ?? '').trim()
  const namaLengkap = String(payload.nama_lengkap ?? '').trim()
  if (!nis) return { error: 'NIS wajib diisi.' }
  if (!namaLengkap) return { error: 'Nama lengkap wajib diisi.' }

  const tahunMasuk = cleanYear(payload.tahun_masuk)
  if (Number.isNaN(tahunMasuk)) return { error: 'Tahun masuk harus berupa angka tahun yang valid.' }

  const duplicateNis = await queryOne<{ id: string }>(
    'SELECT id FROM santri WHERE nis = ? AND id <> ? LIMIT 1',
    [nis, payload.santri_id]
  )
  if (duplicateNis) return { error: 'NIS sudah digunakan santri lain.' }

  const after = {
    nis,
    nama_lengkap: namaLengkap,
    nik: cleanText(payload.nik),
    tempat_lahir: cleanText(payload.tempat_lahir),
    tanggal_lahir: cleanText(payload.tanggal_lahir),
    jenis_kelamin: cleanText(payload.jenis_kelamin) || 'L',
    nama_ayah: cleanText(payload.nama_ayah),
    nama_ibu: cleanText(payload.nama_ibu),
    no_wa_ortu: cleanText(payload.no_wa_ortu),
    alamat: cleanText(payload.alamat),
    alamat_lengkap: cleanText(payload.alamat_lengkap),
    kecamatan: cleanText(payload.kecamatan),
    kab_kota: cleanText(payload.kab_kota),
    provinsi: cleanText(payload.provinsi),
    tahun_masuk: tahunMasuk,
  }

  // Asrama & kamar TIDAK diubah dari menu rapor (urusan pengurus asrama).
  await execute(`
    UPDATE santri SET
      nis = ?, nama_lengkap = ?, nik = ?, tempat_lahir = ?, tanggal_lahir = ?,
      jenis_kelamin = ?, nama_ayah = ?, nama_ibu = ?, no_wa_ortu = ?,
      alamat = ?, alamat_lengkap = ?, kecamatan = ?, kab_kota = ?, provinsi = ?,
      tahun_masuk = ?, updated_at = ?
    WHERE id = ?
  `, [
    after.nis,
    after.nama_lengkap,
    after.nik,
    after.tempat_lahir,
    after.tanggal_lahir,
    after.jenis_kelamin,
    after.nama_ayah,
    after.nama_ibu,
    after.no_wa_ortu,
    after.alamat,
    after.alamat_lengkap,
    after.kecamatan,
    after.kab_kota,
    after.provinsi,
    after.tahun_masuk,
    new Date().toISOString(),
    payload.santri_id,
  ])

  const changedFields = diffWhitelistedFields(row, after, [
    'nis',
    'nama_lengkap',
    'nik',
    'tempat_lahir',
    'tanggal_lahir',
    'jenis_kelamin',
    'nama_ayah',
    'nama_ibu',
    'no_wa_ortu',
    'alamat',
    'alamat_lengkap',
    'kecamatan',
    'kab_kota',
    'provinsi',
    'tahun_masuk',
  ])

  await logActivity({
    actor: actorFromSession(session),
    module: 'laporan_rapor',
    action: 'update',
    fiturHref: '/dashboard/laporan/rapor',
    logKind: 'update',
    entityType: 'santri',
    entityId: payload.santri_id,
    entityLabel: namaLengkap,
    summary: `Memperbarui identitas santri ${namaLengkap} dari menu cetak rapor`,
    details: { changed_fields: changedFields, riwayat_id: payload.riwayat_id, kelas_id: row.kelas_id },
  })

  revalidatePath('/dashboard/laporan/rapor')
  revalidatePath('/dashboard/santri')
  revalidatePath(`/dashboard/santri/${payload.santri_id}`)

  return {
    success: true,
    data: {
      riwayat_id: row.riwayat_id,
      santri_id: row.santri_id,
      ...after,
      asrama: row.asrama,
      kamar: row.kamar,
      kelas: row.nama_kelas,
      tahun_ajaran: row.tahun_ajaran,
    },
  }
}

export async function getLegerRaporData(kelasId: string, semester: number): Promise<{
  kelasMeta: LegerKelasMeta | null
  kitab: LegerKitabCol[]
  siswa: LegerSiswaRow[]
}> {
  if (!(await assertKelasAccess([kelasId]))) {
    return { kelasMeta: null, kitab: [], siswa: [] }
  }

  const [kelasRow, kitabRaw, siswaList] = await Promise.all([
    queryOne<LegerKelasSqlRow>(`
      SELECT k.id, k.nama_kelas,
             COALESCE(m.nama, '-') AS marhalah_nama,
             COALESCE(ta.nama, '-') AS tahun_ajaran_nama,
             COALESCE(u.full_name, '') AS wali_kelas_nama
      FROM kelas k
      LEFT JOIN marhalah m ON m.id = k.marhalah_id
      LEFT JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id
      LEFT JOIN users u ON u.id = k.wali_kelas_id
      WHERE k.id = ? LIMIT 1
    `, [kelasId]),
    getRaporKitab(kelasId),
    query<LegerSiswaSqlRow>(`
      SELECT rp.id AS riwayat_id,
             s.nis, s.nama_lengkap,
             r.ranking_kelas, r.predikat
      FROM riwayat_pendidikan rp
      JOIN santri s ON s.id = rp.santri_id
      LEFT JOIN ranking r ON r.riwayat_pendidikan_id = rp.id AND r.semester = ?
      WHERE rp.kelas_id = ? AND rp.status_riwayat = 'aktif' AND s.status_global = 'aktif'
      ORDER BY s.nama_lengkap
    `, [semester, kelasId]),
  ])

  const kelasMeta: LegerKelasMeta | null = kelasRow
    ? {
        id: String(kelasRow.id),
        nama_kelas: String(kelasRow.nama_kelas || '-'),
        marhalah_nama: String(kelasRow.marhalah_nama || '-'),
        tahun_ajaran_nama: String(kelasRow.tahun_ajaran_nama || '-'),
        wali_kelas_nama: String(kelasRow.wali_kelas_nama || ''),
      }
    : null

  const kitab: LegerKitabCol[] = kitabRaw
    .map(k => ({
      id: k.id,
      kitab_id: k.kitab_id,
      mapel_id: k.mapel_id,
      nama: k.nama_kitab,
      mapel_nama: k.label_mapel,
    }))
    .sort((a, b) => a.nama.localeCompare(b.nama, 'id-ID'))

  if (!siswaList.length || !kitab.length) {
    return { kelasMeta, kitab, siswa: [] }
  }

  const riwayatIds = siswaList.map(s => s.riwayat_id)
  const nilaiRows = await queryChunkedByIds<NilaiAkademikKitabSqlRow>(riwayatIds, (ph, ids) => ({
    sql: `
      SELECT riwayat_pendidikan_id, kitab_id, nilai
      FROM nilai_akademik
      WHERE riwayat_pendidikan_id IN (${ph})
        AND semester = ?
        AND kitab_id IS NOT NULL
        AND nilai IS NOT NULL
    `,
    params: [...ids, semester],
  }))

  const assignedKeys = new Set(kitab.map(k => k.id))
  const nilaiMap = new Map<string, number>()
  nilaiRows.forEach(n => {
    const key = String(n.kitab_id)
    if (assignedKeys.has(key)) {
      nilaiMap.set(`${n.riwayat_pendidikan_id}:${key}`, Number(n.nilai))
    }
  })

  const siswa: LegerSiswaRow[] = siswaList.map(s => {
    const nilai: Record<string, number | null> = {}
    kitab.forEach(k => {
      const val = nilaiMap.get(`${s.riwayat_id}:${k.id}`)
      nilai[k.id] = val !== undefined ? val : null
    })
    const { jumlah, rata, predikat } = hitungRingkasanSiswa(nilai, kitab)
    const hasAnyNilai = Object.values(nilai).some(v => v !== null)
    const parsedRank = Number(s.ranking_kelas)

    return {
      id: s.riwayat_id,
      riwayat_id: s.riwayat_id,
      nis: s.nis || '-',
      nama: s.nama_lengkap || 'Tanpa Nama',
      nilai,
      jumlah,
      rata,
      predikat: hasAnyNilai ? predikat : '-',
      rank: Number.isInteger(parsedRank) && parsedRank > 0 ? parsedRank : '-',
    }
  })

  return { kelasMeta, kitab, siswa }
}

// ─── TITIMANGSA RAPOR (universal) ───────────────────────────────────────────

export async function getRaporTitimangsa(): Promise<{ tempat: string; tanggal: string }> {
  const rows = await query<AppSettingRow>(
    `SELECT key, value FROM app_settings WHERE key IN ('rapor_titimangsa_tempat', 'rapor_titimangsa_tanggal')`
  )
  const map = new Map<string, string>(rows.map(r => [r.key, r.value]))
  return {
    tempat: map.get('rapor_titimangsa_tempat') || 'Sukahideng',
    tanggal: map.get('rapor_titimangsa_tanggal') || '',   // '' = pakai tanggal hari ini
  }
}

export async function saveRaporTitimangsa(tempat: string, tanggal: string) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!hasAnyRole(session, ['admin', 'sekpen', 'akademik'])) {
    return { error: 'Anda tidak punya akses mengatur titimangsa rapor.' }
  }

  const tempatClean = String(tempat ?? '').trim() || 'Sukahideng'
  const tanggalClean = String(tanggal ?? '').trim()   // YYYY-MM-DD atau ''
  if (tanggalClean && !/^\d{4}-\d{2}-\d{2}$/.test(tanggalClean)) {
    return { error: 'Format tanggal tidak valid.' }
  }

  await batch([
    {
      sql: `INSERT INTO app_settings (key, value, updated_at)
            VALUES ('rapor_titimangsa_tempat', ?, datetime('now'))
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      params: [tempatClean],
    },
    {
      sql: `INSERT INTO app_settings (key, value, updated_at)
            VALUES ('rapor_titimangsa_tanggal', ?, datetime('now'))
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      params: [tanggalClean],
    },
  ])

  await logActivity({
    actor: actorFromSession(session),
    module: 'laporan_rapor',
    action: 'update',
    fiturHref: '/dashboard/laporan/rapor',
    logKind: 'update',
    entityType: 'rapor_titimangsa',
    entityId: 'global',
    entityLabel: 'Titimangsa rapor',
    summary: `Mengatur titimangsa rapor: ${tempatClean}${tanggalClean ? `, ${tanggalClean}` : ' (tanggal cetak)'}`,
    details: { tempat: tempatClean, tanggal: tanggalClean },
  })

  revalidatePath('/dashboard/laporan/rapor')
  return { success: true, data: { tempat: tempatClean, tanggal: tanggalClean } }
}

// ─── TANDA TANGAN RAPOR ─────────────────────────────────────────────────────

type TtdSetting = { url: string; x: number; y: number; w: number }
type TtdPimpinan = TtdSetting & { nama: string }

const PIMPINAN_NAMA_DEFAULT = 'Drs. KH. Ii Abdul Basith Wahab'

export async function getRaporTtdPimpinan(): Promise<TtdPimpinan> {
  const rows = await query<AppSettingRow>(
    `SELECT key, value FROM app_settings WHERE key IN
      ('rapor_ttd_pimpinan_url','rapor_ttd_pimpinan_x','rapor_ttd_pimpinan_y','rapor_ttd_pimpinan_w','rapor_ttd_pimpinan_nama')`
  )
  const map = new Map<string, string>(rows.map(r => [r.key, r.value]))
  return {
    url: map.get('rapor_ttd_pimpinan_url') || '',
    x: Number(map.get('rapor_ttd_pimpinan_x') ?? 0) || 0,
    y: Number(map.get('rapor_ttd_pimpinan_y') ?? 0) || 0,
    w: Number(map.get('rapor_ttd_pimpinan_w') ?? 100) || 100,
    nama: map.get('rapor_ttd_pimpinan_nama') || PIMPINAN_NAMA_DEFAULT,
  }
}

export async function saveRaporTtdPimpinan(s: TtdPimpinan) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }
  if (!hasAnyRole(session, ['admin', 'sekpen', 'akademik'])) {
    return { error: 'Anda tidak punya akses mengatur tanda tangan pimpinan.' }
  }
  const url = String(s.url ?? '').trim()
  const x = Math.trunc(Number(s.x) || 0)
  const y = Math.trunc(Number(s.y) || 0)
  const w = Math.max(20, Math.min(400, Math.trunc(Number(s.w) || 100)))
  const nama = String(s.nama ?? '').trim() || PIMPINAN_NAMA_DEFAULT

  await batch([
    ['rapor_ttd_pimpinan_url', url],
    ['rapor_ttd_pimpinan_x', String(x)],
    ['rapor_ttd_pimpinan_y', String(y)],
    ['rapor_ttd_pimpinan_w', String(w)],
    ['rapor_ttd_pimpinan_nama', nama],
  ].map(([key, value]) => ({
    sql: `INSERT INTO app_settings (key, value, updated_at)
          VALUES (?, ?, datetime('now'))
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    params: [key, value],
  })))

  await logActivity({
    actor: actorFromSession(session),
    module: 'laporan_rapor',
    action: 'update',
    fiturHref: '/dashboard/laporan/rapor',
    logKind: 'update',
    entityType: 'rapor_ttd_pimpinan',
    entityId: 'global',
    entityLabel: 'TTD Pimpinan',
    summary: 'Mengatur tanda tangan pimpinan rapor',
    details: { url, x, y, w, nama },
  })

  revalidatePath('/dashboard/laporan/rapor')
  return { success: true, data: { url, x, y, w, nama } }
}

type TtdWali = TtdSetting & { user_id: string | null; nama: string | null }

export async function getRaporTtdWali(kelasId: string): Promise<TtdWali | null> {
  if (!(await assertKelasAccess([kelasId]))) return null
  const kelas = await queryOne<WaliKelasJoinRow>(
    `SELECT k.wali_kelas_id, u.full_name AS wali_nama
     FROM kelas k LEFT JOIN users u ON u.id = k.wali_kelas_id
     WHERE k.id = ? LIMIT 1`, [kelasId]
  )
  if (!kelas?.wali_kelas_id) return null

  const row = await queryOne<TtdWaliSqlRow>(
    'SELECT ttd_url, pos_x, pos_y, width FROM rapor_ttd_wali WHERE user_id = ? LIMIT 1',
    [kelas.wali_kelas_id]
  )
  return {
    user_id: kelas.wali_kelas_id,
    nama: kelas.wali_nama || null,
    url: row?.ttd_url || '',
    x: Number(row?.pos_x ?? 0) || 0,
    y: Number(row?.pos_y ?? 0) || 0,
    w: Number(row?.width ?? 100) || 100,
  }
}

export async function saveRaporTtdWali(kelasId: string, s: TtdSetting) {
  const session = await getSession()
  if (!session) return { error: 'Sesi login tidak ditemukan.' }

  const kelas = await queryOne<{ wali_kelas_id: string | null }>(
    'SELECT wali_kelas_id FROM kelas WHERE id = ? LIMIT 1', [kelasId]
  )
  if (!kelas?.wali_kelas_id) return { error: 'Kelas ini belum punya wali kelas.' }

  if (!(await assertKelasAccess([kelasId]))) {
    return { error: 'Anda hanya bisa mengatur tanda tangan untuk kelas yang Anda wali-i.' }
  }

  const url = String(s.url ?? '').trim()
  const x = Math.trunc(Number(s.x) || 0)
  const y = Math.trunc(Number(s.y) || 0)
  const w = Math.max(20, Math.min(400, Math.trunc(Number(s.w) || 100)))

  await execute(`
    INSERT INTO rapor_ttd_wali (user_id, ttd_url, pos_x, pos_y, width, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET
      ttd_url = excluded.ttd_url, pos_x = excluded.pos_x,
      pos_y = excluded.pos_y, width = excluded.width, updated_at = excluded.updated_at
  `, [kelas.wali_kelas_id, url, x, y, w])

  await logActivity({
    actor: actorFromSession(session),
    module: 'laporan_rapor',
    action: 'update',
    fiturHref: '/dashboard/laporan/rapor',
    logKind: 'update',
    entityType: 'rapor_ttd_wali',
    entityId: kelas.wali_kelas_id,
    entityLabel: 'TTD Wali Kelas',
    summary: `Mengatur tanda tangan wali kelas (kelas ${kelasId})`,
    details: { kelas_id: kelasId, url, x, y, w },
  })

  revalidatePath('/dashboard/laporan/rapor')
  return { success: true, data: { url, x, y, w } }
}

export async function getKelasList(tahunAjaranId?: number) {
  const session = await getSession()
  if (!session) return []

  let taId = tahunAjaranId
  if (!taId) {
    const aktif = await getCachedTahunAjaranAktif()
    taId = aktif?.id
  }

  let sql = 'SELECT id, nama_kelas FROM kelas'
  const params: unknown[] = []
  if (taId) {
    sql += ' WHERE tahun_ajaran_id = ?'
    params.push(taId)
  }

  // Guru/wali_kelas hanya bisa lihat kelas yang diajar / kelas walinya
  const ownIds = await getOwnKelasIds(session, { tahunAjaranId: taId })
  if (ownIds !== null) {
    if (ownIds.length === 0) return []
    sql += taId ? ' AND' : ' WHERE'
    sql += ` id IN (${ownIds.map(() => '?').join(',')})`
    params.push(...ownIds)
  }

  const data = await query<KelasSimpleSqlRow>(sql, params)
  return data.sort((a, b) =>
    a.nama_kelas.localeCompare(b.nama_kelas, undefined, { numeric: true, sensitivity: 'base' })
  )
}

export async function getTahunAjaran(): Promise<string> {
  try {
    const ta = await getCachedTahunAjaranAktif()
    if (ta?.nama) return ta.nama
  } catch {}

  // Fallback: hitung otomatis berdasarkan bulan
  const now = new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  if (month >= 7) return `${year}/${year + 1}`
  return `${year - 1}/${year}`
}
