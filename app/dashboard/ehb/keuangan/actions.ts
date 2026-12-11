'use server'

import { batch, execute, getDB, query, queryOne } from '@/lib/db'
import { getSession } from '@/lib/auth/session'
import { assertFeature } from '@/lib/auth/feature'
import { actorFromSession, logActivity } from '@/lib/activity-log'
import { revalidatePath } from 'next/cache'
import { getGuruKitabResolvedForEhb } from '@/lib/akademik/guru-kitab'
import { ehbParticipantsCte } from '@/lib/akademik/ehb-participants'
import { linkedRabItemsSql, normalizeRabSave, rabWriteStatements, type RabSaveRequest } from './rab-write'

export type ActiveEvent = {
  id: number
  nama: string
  semester: number
  tahun_ajaran_nama: string
}

export type RabKategori = 'atk_administrasi' | 'konsumsi' | 'honorarium'

export type RabItem = {
  id: number
  client_key?: string | null
  ehb_event_id: number
  kategori: RabKategori
  nama_barang: string
  qty: number
  harga: number
  keterangan: string | null
  is_system: number
  system_key: string | null
  urutan: number
}

export type RabItemInput = {
  kategori: RabKategori
  nama_barang: string
  qty: number
  harga: number
  keterangan?: string | null
  is_system?: number
  system_key?: string | null
  urutan?: number
}

export type KeuanganSigners = {
  ketua: string
  bendahara: string
  wakil_akademik: string
  wakil_keuangan: string
}

export type TransaksiTipe = 'pemasukan' | 'pengeluaran'

export type TransaksiItem = {
  id: number
  ehb_event_id: number
  tipe: TransaksiTipe
  tanggal: string
  kategori: string
  uraian: string
  qty: number
  harga: number
  nominal: number
  keterangan: string | null
  rab_item_id: number | null
  is_system: number
  system_key: string | null
  urutan: number
}

export type TransaksiInput = {
  tipe: TransaksiTipe
  tanggal: string
  kategori: string
  uraian: string
  qty?: number
  harga?: number
  nominal: number
  keterangan?: string | null
  rab_item_id?: number | null
  is_system?: number
  system_key?: string | null
  urutan?: number
}

export type HonorJenis = 'pembuatan_soal' | 'pengisian_rapor' | 'pemeriksaan_hasil' | 'pengawasan'
export type HonorWaktu = 'shubuh' | 'ashar' | 'maghrib'

export type HonorTarif = {
  pembuatan_soal: number
  pengisian_rapor: number
  pemeriksaan_hasil: number
  pengawasan: number
}

export type HonorMapelConfig = {
  id: number
  ehb_event_id: number
  marhalah_id: number | null
  marhalah_nama: string
  waktu: HonorWaktu
  jumlah_mapel: number
}

export type MapelEhbOption = {
  id: number
  nama: string
}

export type HonorItem = {
  id: string
  jenis: HonorJenis
  guru_id: number | null
  mapel_id?: number | null
  mapel_nama?: string | null
  nama: string
  qty: number
  tarif: number
  total: number
  detail: string
  editable: boolean
}

export type HonorPanitiaRow = {
  panitia_id: number
  tipe: 'inti' | 'seksi'
  jabatan_key: string | null
  seksi_key: string | null
  peran: 'ketua' | 'anggota' | null
  nama: string
  nominal: number
  keterangan: string | null
  urutan: number
}

export type HonorPanitiaData = {
  budget: number
  rows: HonorPanitiaRow[]
}

export type HonorPanitiaInput = {
  panitia_id: number
  nominal: number
  keterangan?: string | null
}

export type PemeriksaanBasis = {
  marhalah_id: number | null
  marhalah_nama: string
  jumlah_santri: number
  jumlah_mapel: number
  jumlah_hasil: number
}

export type RabAutoBasis = {
  totalHasilUjian: number
  totalPemeriksaan: number
  jumlahKelasPeserta: number
  rekomendasiRim: number
  pembuatanSoal: number
  pemeriksaan: PemeriksaanBasis[]
  raporSantri: number
  totalSesiEhb: number
  jumlahPanitia: number
  jumlahPengawas: number
}

const KEUANGAN_HREF = '/dashboard/ehb/keuangan'

async function requireKeuanganAccess() {
  const session = await assertFeature(KEUANGAN_HREF)
  if ('error' in session) throw new Error(session.error)
  return session
}

let keuanganSchemaReady: Promise<void> | null = null

export async function ensureKeuanganSchema() {
  keuanganSchemaReady ??= ensureKeuanganSchemaOnce().catch(error => {
    keuanganSchemaReady = null
    throw error
  })
  await keuanganSchemaReady
}

async function ensureKeuanganSchemaOnce() {
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_rab_item (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      kategori       TEXT NOT NULL,
      nama_barang    TEXT NOT NULL,
      qty            REAL NOT NULL DEFAULT 0,
      harga          INTEGER NOT NULL DEFAULT 0,
      keterangan     TEXT,
      is_system      INTEGER NOT NULL DEFAULT 0,
      system_key     TEXT,
      urutan         INTEGER NOT NULL DEFAULT 0,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_rab_item_event
    ON ehb_rab_item(ehb_event_id, kategori, urutan)
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_keuangan_transaksi (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      tipe           TEXT NOT NULL,
      tanggal        TEXT NOT NULL,
      kategori       TEXT NOT NULL,
      uraian         TEXT NOT NULL,
      qty            REAL NOT NULL DEFAULT 1,
      harga          INTEGER NOT NULL DEFAULT 0,
      nominal        INTEGER NOT NULL DEFAULT 0,
      keterangan     TEXT,
      rab_item_id    INTEGER REFERENCES ehb_rab_item(id) ON DELETE SET NULL,
      is_system      INTEGER NOT NULL DEFAULT 0,
      system_key     TEXT,
      urutan         INTEGER NOT NULL DEFAULT 0,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_keuangan_transaksi_event
    ON ehb_keuangan_transaksi(ehb_event_id, tanggal, tipe, urutan)
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_keuangan_signer (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      role           TEXT NOT NULL,
      nama           TEXT NOT NULL DEFAULT '',
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT,
      UNIQUE(ehb_event_id, role)
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_honor_mapel_config (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      marhalah_id    INTEGER REFERENCES marhalah(id),
      waktu          TEXT NOT NULL,
      jumlah_mapel   INTEGER NOT NULL DEFAULT 0,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT,
      UNIQUE(ehb_event_id, marhalah_id, waktu)
    )
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_honor_manual (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      jenis          TEXT NOT NULL,
      guru_id        INTEGER REFERENCES data_guru(id),
      nama           TEXT NOT NULL,
      kitab_id       INTEGER REFERENCES kitab(id),
      kitab_nama     TEXT,
      mapel_id       INTEGER REFERENCES mapel(id),
      mapel_nama     TEXT,
      qty            REAL NOT NULL DEFAULT 0,
      keterangan     TEXT,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_honor_manual_event
    ON ehb_honor_manual(ehb_event_id, jenis, nama)
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_pembuat_soal (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      mapel_id       INTEGER NOT NULL REFERENCES mapel(id),
      guru_id        INTEGER REFERENCES data_guru(id),
      nama_guru      TEXT,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT,
      UNIQUE(ehb_event_id, mapel_id)
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_pembuat_soal_event
    ON ehb_pembuat_soal(ehb_event_id, guru_id)
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_pembuat_soal_marhalah (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      marhalah_id    INTEGER NOT NULL REFERENCES marhalah(id),
      mapel_id       INTEGER NOT NULL REFERENCES mapel(id),
      guru_id        INTEGER REFERENCES data_guru(id),
      nama_guru      TEXT,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT,
      UNIQUE(ehb_event_id, marhalah_id, mapel_id)
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_pembuat_soal_marhalah_event
    ON ehb_pembuat_soal_marhalah(ehb_event_id, marhalah_id, guru_id)
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_pembuat_soal_scope (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      scope_type     TEXT NOT NULL,
      scope_id       TEXT NOT NULL,
      scope_nama     TEXT NOT NULL,
      marhalah_id    INTEGER REFERENCES marhalah(id),
      kelas_id       TEXT REFERENCES kelas(id),
      kitab_id       INTEGER REFERENCES kitab(id),
      mapel_id       INTEGER REFERENCES mapel(id),
      guru_id        INTEGER REFERENCES data_guru(id),
      nama_guru      TEXT,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_pembuat_soal_scope_event
    ON ehb_pembuat_soal_scope(ehb_event_id, scope_type, guru_id)
  `)
  await execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ehb_pembuat_soal_scope_kitab
    ON ehb_pembuat_soal_scope(ehb_event_id, scope_type, scope_id, kitab_id)
    WHERE kitab_id IS NOT NULL
  `)
  await execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS uq_ehb_pembuat_soal_scope_legacy
    ON ehb_pembuat_soal_scope(ehb_event_id, scope_type, scope_id, mapel_id)
    WHERE kitab_id IS NULL AND mapel_id IS NOT NULL
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_absensi_pengawas (
      id                  INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id        INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      jadwal_pengawas_id  INTEGER NOT NULL REFERENCES ehb_jadwal_pengawas(id) ON DELETE CASCADE,
      status              TEXT NOT NULL DEFAULT 'TIDAK_HADIR',
      badal_source        TEXT,
      badal_pengawas_id   INTEGER REFERENCES ehb_pengawas(id),
      badal_panitia_id    INTEGER REFERENCES ehb_panitia(id),
      badal_nama          TEXT,
      created_at          TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at          TEXT,
      UNIQUE(ehb_event_id, jadwal_pengawas_id)
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_absensi_pengawas_event
    ON ehb_absensi_pengawas(ehb_event_id, status)
  `)
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_honor_panitia (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      panitia_id     INTEGER NOT NULL REFERENCES ehb_panitia(id) ON DELETE CASCADE,
      nominal        INTEGER NOT NULL DEFAULT 0,
      keterangan     TEXT,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT,
      UNIQUE(ehb_event_id, panitia_id)
    )
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_honor_panitia_event
    ON ehb_honor_panitia(ehb_event_id, panitia_id)
  `)
  try {
    await execute(`ALTER TABLE ehb_honor_manual ADD COLUMN mapel_id INTEGER REFERENCES mapel(id)`)
  } catch {}
  try {
    await execute(`ALTER TABLE ehb_honor_manual ADD COLUMN mapel_nama TEXT`)
  } catch {}
  try {
    await execute(`ALTER TABLE ehb_honor_manual ADD COLUMN kitab_id INTEGER REFERENCES kitab(id)`)
  } catch {}
  try {
    await execute(`ALTER TABLE ehb_honor_manual ADD COLUMN kitab_nama TEXT`)
  } catch {}
  await execute(`
    INSERT OR IGNORE INTO fitur_akses (group_name, title, href, icon, roles, is_active, urutan)
    VALUES ('EHB', 'Keuangan', '/dashboard/ehb/keuangan', 'Wallet', '["admin"]', 1, 12)
  `)
}

export async function getActiveEventForKeuangan() {
  await requireKeuanganAccess()
  return queryOne<ActiveEvent>(`
    SELECT e.id, e.nama, e.semester, ta.nama as tahun_ajaran_nama
    FROM ehb_event e
    JOIN tahun_ajaran ta ON ta.id = e.tahun_ajaran_id
    WHERE e.is_active = 1
    ORDER BY e.id DESC
    LIMIT 1
  `)
}

const rabRowsSql = `
    SELECT id, client_key, ehb_event_id, kategori, nama_barang, qty, harga, keterangan, is_system, system_key, urutan
    FROM ehb_rab_item
    WHERE ehb_event_id = ?
    ORDER BY
      CASE kategori
        WHEN 'atk_administrasi' THEN 0
        WHEN 'konsumsi' THEN 1
        ELSE 2
      END,
      urutan,
      id
`

const rabRevisionSql = 'SELECT revision, request_id, request_hash FROM ehb_rab_revision WHERE ehb_event_id = ?'
type RabRevision = { revision: string; request_id: string; request_hash: string }

export async function getKetuaPelaksanaName(eventId: number) {
  await ensureKeuanganSchema()
  const row = await queryOne<{ nama: string }>(`
    SELECT nama
    FROM ehb_panitia
    WHERE ehb_event_id = ? AND tipe = 'inti' AND jabatan_key = 'ketua'
    LIMIT 1
  `, [eventId])
  return row?.nama || ''
}

const panitiaSignersSql = `
    SELECT jabatan_key, nama
    FROM ehb_panitia
    WHERE ehb_event_id = ? AND tipe = 'inti' AND jabatan_key IN ('ketua', 'bendahara')
`
const savedSignersSql = 'SELECT role, nama FROM ehb_keuangan_signer WHERE ehb_event_id = ?'

function resolveSigners(
  panitiaRows: { jabatan_key: string; nama: string }[],
  signerRows: { role: string; nama: string }[],
): KeuanganSigners {
  const saved = new Map(signerRows.map(row => [row.role, row.nama]))
  const ketuaPanitia = panitiaRows.find(row => row.jabatan_key === 'ketua')?.nama || ''
  const bendaharaPanitia = panitiaRows.find(row => row.jabatan_key === 'bendahara')?.nama || ''

  return {
    ketua: saved.get('ketua') ?? ketuaPanitia,
    bendahara: saved.get('bendahara') ?? bendaharaPanitia,
    wakil_akademik: saved.get('wakil_akademik') || '',
    wakil_keuangan: saved.get('wakil_keuangan') || '',
  }
}

async function getRabSnapshot(eventId: number) {
  const db = await getDB()
  const [rows, revision, panitia, signers] = await db.batch([
    db.prepare(rabRowsSql).bind(eventId),
    db.prepare(rabRevisionSql).bind(eventId),
    db.prepare(panitiaSignersSql).bind(eventId),
    db.prepare(savedSignersSql).bind(eventId),
  ])
  return {
    rows: rows.results as RabItem[],
    revision: (revision.results[0] as RabRevision | undefined)?.revision ?? '',
    signers: resolveSigners(
      panitia.results as { jabatan_key: string; nama: string }[],
      signers.results as { role: string; nama: string }[],
    ),
  }
}

export async function getRabData(eventId: number) {
  await requireKeuanganAccess()
  await ensureKeuanganSchema()
  const [snapshot, autoBasis] = await Promise.all([getRabSnapshot(eventId), getRabAutoBasis(eventId)])
  return { snapshot, autoBasis }
}

const priorRabEventsSql = `
    FROM ehb_event e
    JOIN ehb_event target ON target.id = ? AND target.is_active = 1
    JOIN tahun_ajaran ta ON ta.id = e.tahun_ajaran_id
    WHERE e.is_active = 0
      AND (COALESCE(e.tanggal_mulai, substr(e.created_at, 1, 10)), e.id)
        < (COALESCE(target.tanggal_mulai, substr(target.created_at, 1, 10)), target.id)
      AND EXISTS (SELECT 1 FROM ehb_rab_item r WHERE r.ehb_event_id = e.id)
`

export async function getPriorRabEvents(eventId: number) {
  await requireKeuanganAccess()
  await ensureKeuanganSchema()
  return query<ActiveEvent>(`
    SELECT e.id, e.nama, e.semester, ta.nama AS tahun_ajaran_nama
    ${priorRabEventsSql}
    ORDER BY COALESCE(e.tanggal_mulai, substr(e.created_at, 1, 10)) DESC, e.id DESC
  `, [eventId])
}

export async function getRabTemplate(eventId: number, sourceId: number) {
  await requireKeuanganAccess()
  const rows = await query<Omit<RabItemInput, 'qty'>>(`
    WITH source_event AS (SELECT e.id ${priorRabEventsSql} AND e.id = ?)
    SELECT kategori, nama_barang, harga, keterangan, is_system, system_key, urutan
    FROM ehb_rab_item r JOIN source_event e ON e.id = r.ehb_event_id ORDER BY r.urutan, r.id
  `, [eventId, sourceId])
  if (!rows.length) throw new Error('Event sumber RAB tidak tersedia.')
  return rows
}

async function getRabAutoBasis(eventId: number): Promise<RabAutoBasis> {
  const [pemeriksaan, raporRow, sesiRow, panitiaRow, pengawasRow, soalRow, pemeriksaanResolved] = await Promise.all([
    query<PemeriksaanBasis>(`
      WITH ${ehbParticipantsCte}, exam_packages AS (
        SELECT DISTINCT kelas_id, COALESCE('k:' || kitab_id, 'm:' || mapel_id) AS item_key
        FROM ehb_jadwal
        WHERE ehb_event_id = ?
      )
      SELECT
        m.id as marhalah_id,
        COALESCE(m.nama, 'Tanpa Marhalah') as marhalah_nama,
        COUNT(DISTINCT p.santri_id) as jumlah_santri,
        COUNT(DISTINCT j.item_key) as jumlah_mapel,
        COUNT(*) as jumlah_hasil
      FROM ehb_participants p
      JOIN kelas k ON k.id = p.kelas_id
      JOIN marhalah m ON m.id = k.marhalah_id
      JOIN exam_packages j ON j.kelas_id = k.id
      GROUP BY m.id, m.nama, m.urutan
      ORDER BY m.urutan
    `, [eventId, eventId]),
    queryOne<{ total: number; kelas: number }>(`
      WITH ${ehbParticipantsCte}
      SELECT COUNT(DISTINCT CASE WHEN m.nama NOT LIKE '%Mutawassithah%' THEN p.santri_id END) AS total,
        (SELECT COUNT(*) FROM ehb_kelas_jam WHERE ehb_event_id = ?) AS kelas
      FROM ehb_participants p
      JOIN kelas k ON k.id = p.kelas_id
      JOIN marhalah m ON m.id = k.marhalah_id
    `, [eventId, eventId]),
    queryOne<{ total: number }>(`
      SELECT COUNT(*) as total
      FROM (
        SELECT DISTINCT tanggal, sesi_id
        FROM ehb_jadwal
        WHERE ehb_event_id = ?
      )
    `, [eventId]),
    queryOne<{ total: number }>(`
      SELECT COUNT(*) as total
      FROM ehb_panitia
      WHERE ehb_event_id = ?
    `, [eventId]),
    queryOne<{ total: number }>(`
      SELECT COUNT(*) as total
      FROM ehb_pengawas
      WHERE ehb_event_id = ?
    `, [eventId]),
    queryOne<{ total: number }>(`
      SELECT COUNT(*) as total
      FROM (
        SELECT DISTINCT
          CASE WHEN m.nama LIKE '%Mutawassithah%' THEN 'kelas' ELSE 'marhalah' END as scope_type,
          CASE WHEN m.nama LIKE '%Mutawassithah%' THEN k.id ELSE CAST(m.id AS TEXT) END as scope_id,
          COALESCE('k:' || j.kitab_id, 'm:' || j.mapel_id) AS item_key
        FROM ehb_jadwal j
        JOIN kelas k ON k.id = j.kelas_id
        JOIN marhalah m ON m.id = k.marhalah_id
        WHERE j.ehb_event_id = ?
      )
    `, [eventId]),
    getGuruKitabResolvedForEhb(eventId),
  ])

  const totalHasilUjian = pemeriksaan.reduce((sum, item) => sum + Number(item.jumlah_hasil || 0), 0)
  // Budget each exam package once, plus any additional assigned examiners.
  const countedPackages = new Set<string>()
  let totalPemeriksaan = totalHasilUjian
  for (const item of pemeriksaanResolved) {
    const itemKey = item.kitab_id != null ? `k:${item.kitab_id}` : `m:${item.mapel_id}`
    const key = `${item.kelas_id}|${itemKey}`
    if (countedPackages.has(key)) totalPemeriksaan += item.jumlah_santri
    countedPackages.add(key)
  }

  return {
    totalHasilUjian,
    totalPemeriksaan,
    jumlahKelasPeserta: Number(raporRow?.kelas || 0),
    rekomendasiRim: Math.max(1, Math.ceil(totalHasilUjian / 500)),
    pembuatanSoal: Number(soalRow?.total || 0),
    pemeriksaan: pemeriksaan.map(item => ({
      ...item,
      jumlah_santri: Number(item.jumlah_santri || 0),
      jumlah_mapel: Number(item.jumlah_mapel || 0),
      jumlah_hasil: Number(item.jumlah_hasil || 0),
    })),
    raporSantri: Number(raporRow?.total || 0),
    totalSesiEhb: Number(sesiRow?.total || 0),
    jumlahPanitia: Number(panitiaRow?.total || 0),
    jumlahPengawas: Number(pengawasRow?.total || 0),
  }
}

export async function saveRabItems(eventId: number, actorId: string, request: RabSaveRequest) {
  const session = await assertFeature(KEUANGAN_HREF)
  if ('error' in session) return { ok: false as const, error: session.error }
  if (session.id !== actorId) return { ok: false as const, error: 'Sesi RAB sudah berubah. Muat ulang halaman.' }
  if (!Number.isSafeInteger(eventId) || eventId <= 0) {
    return { ok: false as const, error: 'Event RAB tidak valid.' }
  }
  let changes: ReturnType<typeof normalizeRabSave>
  try {
    changes = normalizeRabSave(request)
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : 'Perubahan RAB tidak valid.' }
  }
  await ensureKeuanganSchema()
  const db = await getDB()
  const revision = crypto.randomUUID()
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([session.id, request.revision, changes])))
  const hash = [...new Uint8Array(digest)].map(value => value.toString(16).padStart(2, '0')).join('')
  const statements = rabWriteStatements(eventId, request, changes, revision, hash)
  const results = await db.batch([
    ...statements.map(statement => db.prepare(statement.sql).bind(...statement.params)),
    db.prepare(rabRevisionSql).bind(eventId),
    db.prepare(rabRowsSql).bind(eventId),
    db.prepare(linkedRabItemsSql + ' LIMIT 1').bind(JSON.stringify(changes.deletes)),
    db.prepare('SELECT id FROM ehb_event WHERE id = ? AND is_active = 1').bind(eventId),
  ])
  const state = results[statements.length].results[0] as RabRevision | undefined
  if (!results[statements.length + 3].results.length) {
    return { ok: false as const, conflict: true, error: 'Event ini sudah tidak aktif. Draf RAB tetap tersedia.' }
  }
  if (state?.request_id !== request.requestId || state.request_hash !== hash) {
    if (results[statements.length + 2].results.length) {
      return { ok: false as const, error: 'Item yang dipakai di Buku Kas tidak bisa dihapus. Urungkan penghapusan atau muat ulang RAB.' }
    }
    return { ok: false as const, conflict: true, error: 'RAB sudah berubah. Muat versi terbaru setelah meninjau draf Anda.' }
  }
  if (state.revision === revision) {
    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_keuangan',
      action: 'update',
      fiturHref: KEUANGAN_HREF,
      logKind: 'update',
      entityType: 'ehb_rab_batch',
      entityId: String(eventId),
      entityLabel: 'RAB EHB',
      summary: 'Menyimpan perubahan RAB EHB',
      details: {
        event_id: eventId,
        request_id: request.requestId,
        upserts: changes.upserts.length,
        deletes: changes.deletes,
        signer_roles: changes.signers.map(signer => signer.role),
      },
    })
  }
  return { ok: true as const, revision: state.revision, rows: results[statements.length + 1].results as RabItem[] }
}

export async function getTransaksiItems(eventId: number) {
  await requireKeuanganAccess()
  await ensureKeuanganSchema()
  return query<TransaksiItem>(`
    SELECT
      id, ehb_event_id, tipe, tanggal, kategori, uraian, qty, harga, nominal,
      keterangan, rab_item_id, is_system, system_key, urutan
    FROM ehb_keuangan_transaksi
    WHERE ehb_event_id = ?
    ORDER BY tanggal, CASE tipe WHEN 'pemasukan' THEN 0 ELSE 1 END, urutan, id
  `, [eventId])
}

export async function saveTransaksiItems(eventId: number, items: TransaksiInput[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKeuanganSchema()

  const cleanItems = items
    .map((item, index) => {
      const qty = Number.isFinite(Number(item.qty)) ? Number(item.qty) : 1
      const harga = Math.max(0, Math.round(Number(item.harga) || 0))
      const nominal = Math.max(0, Math.round(Number(item.nominal) || qty * harga || 0))
      return {
        ...item,
        tanggal: item.tanggal || '',
        kategori: item.kategori.trim(),
        uraian: item.uraian.trim(),
        qty,
        harga,
        nominal,
        keterangan: item.keterangan?.trim() || null,
        is_system: item.is_system ? 1 : 0,
        urutan: item.urutan ?? index + 1,
      }
    })
    .filter(item => item.tanggal && item.kategori && item.uraian)

  // A draft may still reference a RAB item another operator just removed.
  // A foreign-key failure must leave the previously recorded Buku Kas intact.
  try {
    await batch([
      { sql: 'DELETE FROM ehb_keuangan_transaksi WHERE ehb_event_id = ?', params: [eventId] },
      ...cleanItems.map(item => ({
        sql: `
          INSERT INTO ehb_keuangan_transaksi
            (ehb_event_id, tipe, tanggal, kategori, uraian, qty, harga, nominal, keterangan, rab_item_id, is_system, system_key, urutan)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `,
        params: [
          eventId,
          item.tipe,
          item.tanggal,
          item.kategori,
          item.uraian,
          item.qty,
          item.harga,
          item.nominal,
          item.keterangan,
          item.rab_item_id ?? null,
          item.is_system,
          item.system_key ?? null,
          item.urutan,
        ],
      })),
    ])
  } catch (error) {
    console.error('[ehb-keuangan] Gagal menyimpan Buku Kas', error)
    return { error: 'Buku Kas gagal disimpan. Periksa kembali item RAB yang dipilih.' }
  }

  revalidatePath('/dashboard/ehb/keuangan')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_keuangan',
    action: 'update',
    fiturHref: '/dashboard/ehb/keuangan',
    logKind: 'update',
    entityType: 'ehb_transaksi_batch',
    entityId: String(eventId),
    entityLabel: 'Transaksi EHB',
    summary: `Menyimpan ${cleanItems.length} transaksi EHB`,
    details: { event_id: eventId, total_items: cleanItems.length },
  })
  return { success: true, saved: cleanItems.length }
}

const DEFAULT_MAPEL_BY_MARHALAH: Record<string, Record<HonorWaktu, number>> = {
  'Tamhidiyyah 1': { shubuh: 1, ashar: 2, maghrib: 1 },
  'Tamhidiyyah 2': { shubuh: 2, ashar: 2, maghrib: 0 },
  'Ibtidaiyyah 1': { shubuh: 3, ashar: 3, maghrib: 2 },
  'Ibtidaiyyah 2': { shubuh: 3, ashar: 3, maghrib: 2 },
  'Ibtidaiyyah 3': { shubuh: 3, ashar: 3, maghrib: 2 },
}

function normalizeMarhalahName(name: string) {
  return name.replace(/\s+/g, ' ').trim()
}

export async function ensureHonorMapelDefaults(eventId: number) {
  await ensureKeuanganSchema()
  const marhalahList = await query<{ id: number; nama: string }>(`
    SELECT DISTINCT m.id, m.nama
    FROM ehb_kelas_jam kj
    JOIN kelas k ON k.id = kj.kelas_id
    JOIN marhalah m ON m.id = k.marhalah_id
    WHERE kj.ehb_event_id = ?
    ORDER BY m.urutan
  `, [eventId])

  const existing = await query<{ marhalah_id: number; waktu: HonorWaktu }>(`
    SELECT marhalah_id, waktu
    FROM ehb_honor_mapel_config
    WHERE ehb_event_id = ?
  `, [eventId])
  const existingKeys = new Set(existing.map(row => `${row.marhalah_id}-${row.waktu}`))

  const statements: { sql: string; params?: unknown[] }[] = []
  for (const marhalah of marhalahList) {
    const normalizedName = normalizeMarhalahName(marhalah.nama)
    const defaults = DEFAULT_MAPEL_BY_MARHALAH[normalizedName] ?? { shubuh: 0, ashar: 0, maghrib: 0 }
    for (const waktu of ['shubuh', 'ashar', 'maghrib'] as HonorWaktu[]) {
      const key = `${marhalah.id}-${waktu}`
      if (existingKeys.has(key)) continue
      statements.push({
        sql: `
          INSERT INTO ehb_honor_mapel_config (ehb_event_id, marhalah_id, waktu, jumlah_mapel)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(ehb_event_id, marhalah_id, waktu) DO NOTHING
        `,
        params: [eventId, marhalah.id, waktu, defaults[waktu]],
      })
    }
  }

  if (statements.length > 0) await batch(statements)
}

export async function getHonorTarif(eventId: number): Promise<HonorTarif> {
  await ensureKeuanganSchema()
  const rows = await query<{ system_key: string | null; harga: number }>(`
    SELECT system_key, harga
    FROM ehb_rab_item
    WHERE ehb_event_id = ? AND kategori = 'honorarium'
  `, [eventId])

  const getPrice = (...keys: string[]) => Number(rows.find(row => row.system_key && keys.includes(row.system_key))?.harga || 0)

  return {
    pembuatan_soal: getPrice('honor_pembuatan_soal'),
    pengisian_rapor: getPrice('honor_pengisian_rapor'),
    pemeriksaan_hasil: getPrice('honor_pemeriksaan_hasil'),
    pengawasan: getPrice('honor_pengawasan'),
  }
}

export async function getHonorMapelConfig(eventId: number) {
  await ensureHonorMapelDefaults(eventId)
  return query<HonorMapelConfig>(`
    SELECT c.id, c.ehb_event_id, c.marhalah_id, m.nama as marhalah_nama, c.waktu, c.jumlah_mapel
    FROM ehb_honor_mapel_config c
    JOIN marhalah m ON m.id = c.marhalah_id
    WHERE c.ehb_event_id = ?
    ORDER BY m.urutan,
      CASE c.waktu WHEN 'shubuh' THEN 0 WHEN 'ashar' THEN 1 ELSE 2 END
  `, [eventId])
}

export async function saveHonorMapelConfig(eventId: number, configs: { marhalah_id: number; waktu: HonorWaktu; jumlah_mapel: number }[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKeuanganSchema()

  if (configs.length > 0) {
    await batch(configs.map(config => ({
      sql: `
        INSERT INTO ehb_honor_mapel_config (ehb_event_id, marhalah_id, waktu, jumlah_mapel)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(ehb_event_id, marhalah_id, waktu) DO UPDATE SET
          jumlah_mapel = excluded.jumlah_mapel,
          updated_at = datetime('now')
      `,
      params: [eventId, config.marhalah_id, config.waktu, Math.max(0, Math.round(Number(config.jumlah_mapel) || 0))],
    })))
  }

  revalidatePath('/dashboard/ehb/keuangan')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_keuangan',
    action: 'update',
    fiturHref: '/dashboard/ehb/keuangan',
    logKind: 'update',
    entityType: 'ehb_honor_mapel_batch',
    entityId: String(eventId),
    entityLabel: 'Honor mapel EHB',
    summary: `Menyimpan konfigurasi honor mapel (${configs.length} baris)`,
    details: { event_id: eventId, total_rows: configs.length },
  })
  return { success: true, saved: configs.length }
}

export async function getGuruOptionsForHonor() {
  return query<{ id: number; nama: string }>(`
    SELECT id, nama_lengkap as nama
    FROM data_guru
    ORDER BY nama_lengkap
  `)
}

export async function getKitabEhbOptions(eventId: number) {
  await ensureKeuanganSchema()
  return query<MapelEhbOption>(`
    SELECT DISTINCT kt.id, kt.nama_kitab AS nama
    FROM ehb_jadwal j
    JOIN kitab kt ON kt.id = j.kitab_id
    WHERE j.ehb_event_id = ?
    ORDER BY kt.nama_kitab
  `, [eventId])
}

export async function getPembuatanSoalManual(eventId: number) {
  await ensureKeuanganSchema()
  const rows = await query<{ id: number; guru_id: number | null; nama: string; kitab_id: number | null; kitab_nama: string | null; mapel_id: number | null; mapel_nama: string | null; qty: number; keterangan: string | null }>(`
    SELECT id, guru_id, nama, kitab_id, COALESCE(kitab_nama, mapel_nama) AS kitab_nama, mapel_id, mapel_nama, qty, keterangan
    FROM ehb_honor_manual
    WHERE ehb_event_id = ? AND jenis = 'pembuatan_soal'
    ORDER BY nama, COALESCE(kitab_nama, mapel_nama)
  `, [eventId])

  if (rows.length > 0) return rows

  return []
}

export async function savePembuatanSoalManual(eventId: number, rows: { guru_id?: number | null; nama: string; kitab_id?: number | null; kitab_nama?: string | null; mapel_id?: number | null; mapel_nama?: string | null; qty: number; keterangan?: string | null }[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKeuanganSchema()

  const cleanRows = rows
    .map(row => ({
      guru_id: row.guru_id ?? null,
      nama: row.nama.trim(),
      kitab_id: row.kitab_id ?? null,
      kitab_nama: row.kitab_nama?.trim() || null,
      mapel_id: row.mapel_id ?? null,
      mapel_nama: row.mapel_nama?.trim() || null,
      qty: Number(row.qty || 0),
      keterangan: row.keterangan?.trim() || null,
    }))
    .filter(row => row.nama && (row.kitab_id || row.mapel_id) && row.qty > 0)

  await execute(`DELETE FROM ehb_honor_manual WHERE ehb_event_id = ? AND jenis = 'pembuatan_soal'`, [eventId])
  if (cleanRows.length > 0) {
    await batch(cleanRows.map(row => ({
      sql: `
        INSERT INTO ehb_honor_manual (ehb_event_id, jenis, guru_id, nama, kitab_id, kitab_nama, mapel_id, mapel_nama, qty, keterangan)
        VALUES (?, 'pembuatan_soal', ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      params: [eventId, row.guru_id, row.nama, row.kitab_id, row.kitab_nama, row.mapel_id, row.mapel_nama, row.qty, row.keterangan],
    })))
  }

  revalidatePath('/dashboard/ehb/keuangan')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_keuangan',
    action: 'update',
    fiturHref: '/dashboard/ehb/keuangan',
    logKind: 'update',
    entityType: 'ehb_honor_manual_batch',
    entityId: String(eventId),
    entityLabel: 'Honor pembuatan soal EHB',
    summary: `Menyimpan honor pembuatan soal untuk ${cleanRows.length} guru`,
    details: { event_id: eventId, total_rows: cleanRows.length },
  })
  return { success: true, saved: cleanRows.length }
}

export async function getHonorDetailData(eventId: number) {
  await requireKeuanganAccess()
  const tarifLoad = getHonorTarif(eventId)
  const [tarif, configs, setup, rows] = await Promise.all([
    tarifLoad,
    getHonorMapelConfig(eventId),
    queryOne<{ hasClasses: number; hasSchedule: number }>(`
      SELECT EXISTS (SELECT 1 FROM ehb_kelas_jam WHERE ehb_event_id = ?) AS hasClasses,
        EXISTS (SELECT 1 FROM ehb_jadwal WHERE ehb_event_id = ?) AS hasSchedule
    `, [eventId, eventId]),
    tarifLoad.then(tarif => getHonorItems(eventId, tarif)),
  ])
  return { tarif, configs, setup, rows }
}

async function getHonorItems(eventId: number, tarif: HonorTarif): Promise<HonorItem[]> {
  const [pembuatSoalRows, raporRows, pemeriksaanResolvedRows, pengawasanRows, pengajarGuruRows] = await Promise.all([
    query<{ guru_id: number | null; nama: string; qty: number; detail: string }>(`
      SELECT
        ps.guru_id,
        COALESCE(dg.nama_lengkap, ps.nama_guru, 'Pembuat soal belum diatur') as nama,
        COUNT(*) as qty,
        GROUP_CONCAT(ps.scope_nama || ' - ' || COALESCE(kt.nama_kitab, mp.nama, '-'), ', ') as detail
      FROM ehb_pembuat_soal_scope ps
      LEFT JOIN kitab kt ON kt.id = ps.kitab_id
      LEFT JOIN mapel mp ON mp.id = COALESCE(kt.mapel_id, ps.mapel_id)
      LEFT JOIN data_guru dg ON dg.id = ps.guru_id
      WHERE ps.ehb_event_id = ? AND (ps.guru_id IS NOT NULL OR COALESCE(ps.nama_guru, '') <> '')
      GROUP BY ps.guru_id, dg.nama_lengkap, ps.nama_guru
      ORDER BY nama
    `, [eventId]),
    query<{ wali_id: string | null; nama: string; qty: number; detail: string }>(`
      WITH ${ehbParticipantsCte}
      SELECT
        COALESCE('guru:' || CASE WHEN u.source_type = 'guru' THEN u.source_ref_id END,
          k.wali_kelas_id, 'guru:' || dg.id) AS wali_id,
        COALESCE(MAX(u.full_name), MAX(dg.nama_lengkap), 'Wali kelas belum diatur') as nama,
        COUNT(DISTINCT p.santri_id) as qty,
        GROUP_CONCAT(DISTINCT k.nama_kelas) as detail
      FROM ehb_participants p
      JOIN kelas k ON k.id = p.kelas_id
      JOIN marhalah m ON m.id = k.marhalah_id
      LEFT JOIN users u ON u.id = k.wali_kelas_id
      LEFT JOIN data_guru dg ON dg.id = k.guru_maghrib_id AND k.wali_kelas_id IS NULL
      WHERE m.nama NOT LIKE '%Mutawassithah%'
      GROUP BY wali_id
      ORDER BY nama
    `, [eventId]),
    getGuruKitabResolvedForEhb(eventId),
    query<{ pengawas_id: number | null; guru_id: number | null; nama: string; qty: number; detail: string }>(`
      WITH hadir AS (
        SELECT
          p.id as pengawas_id,
          p.guru_id,
          p.nama_pengawas as nama,
          r.nomor_ruangan || ' / ' || s.label as detail
        FROM ehb_absensi_pengawas ap
        JOIN ehb_jadwal_pengawas jp ON jp.id = ap.jadwal_pengawas_id
        JOIN ehb_pengawas p ON p.id = jp.pengawas_id
        JOIN ehb_ruangan r ON r.id = jp.ruangan_id
        JOIN ehb_sesi s ON s.id = jp.sesi_id
        WHERE ap.ehb_event_id = ? AND ap.status = 'HADIR'
      ),
      badal_pengawas AS (
        SELECT
          bp.id as pengawas_id,
          bp.guru_id,
          bp.nama_pengawas as nama,
          r.nomor_ruangan || ' / ' || s.label || ' (badal)' as detail
        FROM ehb_absensi_pengawas ap
        JOIN ehb_jadwal_pengawas jp ON jp.id = ap.jadwal_pengawas_id
        JOIN ehb_pengawas bp ON bp.id = ap.badal_pengawas_id
        JOIN ehb_ruangan r ON r.id = jp.ruangan_id
        JOIN ehb_sesi s ON s.id = jp.sesi_id
        WHERE ap.ehb_event_id = ? AND ap.status = 'BADAL' AND ap.badal_source = 'pengawas'
      ),
      badal_panitia AS (
        SELECT
          NULL as pengawas_id,
          ep.guru_id,
          ep.nama as nama,
          r.nomor_ruangan || ' / ' || s.label || ' (badal)' as detail
        FROM ehb_absensi_pengawas ap
        JOIN ehb_jadwal_pengawas jp ON jp.id = ap.jadwal_pengawas_id
        JOIN ehb_panitia ep ON ep.id = ap.badal_panitia_id
        JOIN ehb_ruangan r ON r.id = jp.ruangan_id
        JOIN ehb_sesi s ON s.id = jp.sesi_id
        WHERE ap.ehb_event_id = ? AND ap.status = 'BADAL' AND ap.badal_source = 'panitia'
      ),
      badal_sadesa AS (
        SELECT
          NULL as pengawas_id,
          NULL as guru_id,
          ap.badal_nama as nama,
          r.nomor_ruangan || ' / ' || s.label || ' (badal)' as detail
        FROM ehb_absensi_pengawas ap
        JOIN ehb_jadwal_pengawas jp ON jp.id = ap.jadwal_pengawas_id
        JOIN ehb_ruangan r ON r.id = jp.ruangan_id
        JOIN ehb_sesi s ON s.id = jp.sesi_id
        WHERE ap.ehb_event_id = ? AND ap.status = 'BADAL' AND ap.badal_source IN ('sadesa', 'manual') AND COALESCE(ap.badal_nama, '') <> ''
      ),
      merged AS (
        SELECT * FROM hadir
        UNION ALL SELECT * FROM badal_pengawas
        UNION ALL SELECT * FROM badal_panitia
        UNION ALL SELECT * FROM badal_sadesa
      )
      SELECT
        pengawas_id,
        guru_id,
        nama,
        COUNT(*) as qty,
        GROUP_CONCAT(detail, ', ') as detail
      FROM merged
      GROUP BY COALESCE(CAST(pengawas_id AS TEXT), 'sadesa:' || nama), guru_id, nama
      ORDER BY nama
    `, [eventId, eventId, eventId, eventId]),
    // Guru yang punya role 'guru' atau 'wali_kelas' (main role atau secondary).
    // Dipakai untuk menentukan tarif honor pengawasan: pengawas dari pengajar = tarif RAB penuh.
    query<{ guru_id: number }>(`
      SELECT DISTINCT CAST(u.source_ref_id AS INTEGER) as guru_id
      FROM users u
      WHERE u.source_type = 'guru'
        AND u.source_ref_id IS NOT NULL
        AND (
          u.role IN ('guru', 'wali_kelas')
          OR EXISTS (
            SELECT 1 FROM json_each(COALESCE(u.roles, '[]'))
            WHERE value IN ('guru', 'wali_kelas')
          )
        )
    `),
  ])

  const soalItems: HonorItem[] = pembuatSoalRows
    .filter(row => Number(row.qty || 0) > 0)
    .map(row => ({
      id: `soal-${row.guru_id ?? row.nama}`,
      jenis: 'pembuatan_soal',
      guru_id: row.guru_id,
      mapel_id: null,
      mapel_nama: null,
      nama: row.nama,
      qty: Number(row.qty || 0),
      tarif: tarif.pembuatan_soal,
      total: Number(row.qty || 0) * tarif.pembuatan_soal,
      detail: row.detail || 'Soal EHB',
      editable: false,
    }))

  const raporItems: HonorItem[] = raporRows
    .filter(row => row.wali_id)
    .map(row => ({
      id: `rapor-${row.wali_id}`,
      jenis: 'pengisian_rapor',
      guru_id: null,
      nama: row.nama,
      qty: Number(row.qty || 0),
      tarif: tarif.pengisian_rapor,
      total: Number(row.qty || 0) * tarif.pengisian_rapor,
      detail: row.detail || 'Wali kelas',
      editable: false,
    }))

  const pemeriksaanMap = new Map<number, HonorItem & { details: string[] }>()
  const pemeriksaanPackages = new Set<string>()
  for (const row of pemeriksaanResolvedRows) {
    const qty = Number(row.jumlah_santri || 0)
    if (qty <= 0) continue
    const packageKey = `${row.kelas_id}|${row.kitab_id}|${row.guru_id}`
    if (pemeriksaanPackages.has(packageKey)) continue
    pemeriksaanPackages.add(packageKey)
    if (!pemeriksaanMap.has(row.guru_id)) {
      pemeriksaanMap.set(row.guru_id, {
        id: `periksa-${row.guru_id}`,
        jenis: 'pemeriksaan_hasil',
        guru_id: row.guru_id,
        nama: row.guru_nama,
        qty: 0,
        tarif: tarif.pemeriksaan_hasil,
        total: 0,
        detail: '',
        editable: false,
        details: [],
      })
    }
    const item = pemeriksaanMap.get(row.guru_id)!
    item.qty += qty
    item.total = item.qty * item.tarif
    item.details.push(`${row.nama_kelas} ${row.sesi}: ${row.jumlah_santri} x 1 (${row.kitab_nama})`)
  }
  const pemeriksaanItems = Array.from(pemeriksaanMap.values()).map(({ details, ...item }) => ({
    ...item,
    detail: details.join('; '),
  }))

  const pengajarGuruIds = new Set(
    pengajarGuruRows.map(row => Number(row.guru_id)).filter(id => Number.isFinite(id))
  )
  const POTONGAN_NON_PENGAJAR = 5000

  const pengawasanItems: HonorItem[] = pengawasanRows.map(row => {
    const isPengajar = row.guru_id != null && pengajarGuruIds.has(Number(row.guru_id))
    const tarifPengawas = isPengajar
      ? tarif.pengawasan
      : Math.max(0, tarif.pengawasan - POTONGAN_NON_PENGAJAR)
    const qty = Number(row.qty || 0)
    return {
      id: `pengawas-${row.pengawas_id ?? row.nama}`,
      jenis: 'pengawasan',
      guru_id: row.guru_id,
      nama: row.nama,
      qty,
      tarif: tarifPengawas,
      total: qty * tarifPengawas,
      detail: row.detail || 'Jadwal pengawasan',
      editable: false,
    }
  })

  return [...soalItems, ...raporItems, ...pemeriksaanItems, ...pengawasanItems]
}

export async function getHonorPanitiaData(eventId: number): Promise<HonorPanitiaData> {
  await requireKeuanganAccess()
  await ensureKeuanganSchema()

  const [budgetRow, rows] = await Promise.all([
    queryOne<{ budget: number }>(`
      SELECT harga as budget
      FROM ehb_rab_item
      WHERE ehb_event_id = ? AND kategori = 'honorarium' AND system_key = 'honor_panitia'
      ORDER BY id
      LIMIT 1
    `, [eventId]),
    query<HonorPanitiaRow>(`
      SELECT
        p.id as panitia_id,
        p.tipe,
        p.jabatan_key,
        p.seksi_key,
        p.peran,
        p.nama,
        COALESCE(hp.nominal, 0) as nominal,
        hp.keterangan,
        p.urutan
      FROM ehb_panitia p
      LEFT JOIN ehb_honor_panitia hp
        ON hp.panitia_id = p.id AND hp.ehb_event_id = p.ehb_event_id
      WHERE p.ehb_event_id = ?
      ORDER BY
        CASE p.tipe WHEN 'inti' THEN 0 ELSE 1 END,
        p.urutan,
        p.seksi_key,
        CASE p.peran WHEN 'ketua' THEN 0 ELSE 1 END,
        p.nama
    `, [eventId]),
  ])

  return {
    budget: Number(budgetRow?.budget || 0),
    rows: rows.map(row => ({
      ...row,
      nominal: Number(row.nominal || 0),
    })),
  }
}

export async function saveHonorPanitiaBatch(eventId: number, rows: HonorPanitiaInput[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKeuanganSchema()

  const cleanRows = rows
    .map(row => ({
      panitia_id: Number(row.panitia_id),
      nominal: Math.max(0, Math.round(Number(row.nominal) || 0)),
      keterangan: row.keterangan?.trim() || null,
    }))
    .filter(row => row.panitia_id)

  if (cleanRows.length > 0) {
    await batch(cleanRows.map(row => ({
      sql: `
        INSERT INTO ehb_honor_panitia (ehb_event_id, panitia_id, nominal, keterangan)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(ehb_event_id, panitia_id) DO UPDATE SET
          nominal = excluded.nominal,
          keterangan = excluded.keterangan,
          updated_at = datetime('now')
      `,
      params: [eventId, row.panitia_id, row.nominal, row.keterangan],
    })))
  }

  revalidatePath('/dashboard/ehb/keuangan')
  revalidatePath('/dashboard/ehb/keuangan/honor-panitia')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_keuangan',
    action: 'update',
    fiturHref: '/dashboard/ehb/keuangan',
    logKind: 'update',
    entityType: 'ehb_honor_panitia_batch',
    entityId: String(eventId),
    entityLabel: 'Honor panitia EHB',
    summary: `Menyimpan honor panitia untuk ${cleanRows.length} orang`,
    details: { event_id: eventId, total_rows: cleanRows.length },
  })
  return { success: true, saved: cleanRows.length }
}
