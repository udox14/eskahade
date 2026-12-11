'use server'

import { batch, execute, query, queryOne } from '@/lib/db'
import { getSession } from '@/lib/auth/session'
import { actorFromSession, logActivity } from '@/lib/activity-log'
import { revalidatePath } from 'next/cache'

export type ActiveEvent = {
  id: number
  nama: string
  semester: number
  tahun_ajaran_nama: string
}

export type GuruOption = {
  id: number
  nama: string
}

export type SadesaOption = {
  id: string
  nama: string
  nis: string | null
  asrama: string | null
  kamar: string | null
}

export type EventOption = {
  id: number
  nama: string
  semester: number
  tahun_ajaran_nama: string
  tanggal_mulai: string | null
  tanggal_selesai: string | null
}

export type PanitiaRow = {
  id: number
  ehb_event_id: number
  tipe: 'inti' | 'seksi'
  jabatan_key: string | null
  seksi_key: string | null
  peran: 'ketua' | 'anggota' | null
  guru_id: number | null
  nama: string
  urutan: number
}

export type PanitiaInput = {
  tipe: 'inti' | 'seksi'
  jabatan_key?: string
  seksi_key?: string
  peran?: 'ketua' | 'anggota' | null
  guru_id?: number | null
  nama: string
}

export type PanitiaBatchItem = PanitiaInput & {
  id?: number
}

export type PembuatSoalRow = {
  scope_type: 'marhalah' | 'kelas'
  scope_id: string
  scope_nama: string
  marhalah_id: number | null
  kelas_id: string | null
  kitab_id: number | null
  mapel_id: number | null
  kitab_nama: string
  guru_id: number | null
  nama_guru: string | null
}

export type PembuatSoalInput = {
  scope_type: 'marhalah' | 'kelas'
  scope_id: string
  scope_nama: string
  marhalah_id?: number | null
  kelas_id?: string | null
  kitab_id?: number | null
  mapel_id?: number | null
  guru_id?: number | null
  nama_guru?: string | null
}

export async function ensureKepanitiaanSchema() {
  await execute(`
    CREATE TABLE IF NOT EXISTS ehb_panitia (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
      tipe           TEXT NOT NULL,
      jabatan_key    TEXT,
      seksi_key      TEXT,
      peran          TEXT,
      guru_id        INTEGER REFERENCES data_guru(id),
      nama           TEXT NOT NULL,
      urutan         INTEGER NOT NULL DEFAULT 0,
      created_at     TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at     TEXT
    )
  `)
  await execute(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ehb_panitia_inti_unique
    ON ehb_panitia(ehb_event_id, jabatan_key)
    WHERE tipe = 'inti'
  `)
  await execute(`
    CREATE INDEX IF NOT EXISTS idx_ehb_panitia_event
    ON ehb_panitia(ehb_event_id, tipe, seksi_key, urutan)
  `)
  await execute(`
    INSERT OR IGNORE INTO fitur_akses (group_name, title, href, icon, roles, is_active, urutan)
    VALUES ('EHB', 'Kepanitiaan', '/dashboard/ehb/kepanitiaan', 'UserCog', '["admin"]', 1, 11)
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
}

export async function getActiveEventForKepanitiaan() {
  await ensureKepanitiaanSchema()
  return queryOne<ActiveEvent>(`
    SELECT e.id, e.nama, e.semester, ta.nama as tahun_ajaran_nama
    FROM ehb_event e
    JOIN tahun_ajaran ta ON ta.id = e.tahun_ajaran_id
    WHERE e.is_active = 1
    LIMIT 1
  `)
}

export async function getGuruOptionsForKepanitiaan() {
  return query<GuruOption>(`
    SELECT id, nama_lengkap as nama
    FROM data_guru
    ORDER BY nama_lengkap
  `)
}

export async function getSadesaOptionsForKepanitiaan() {
  return query<SadesaOption>(`
    SELECT id, nama_lengkap as nama, nis, asrama, kamar
    FROM santri
    WHERE status_global = 'aktif'
      AND kategori_santri = 'SADESA'
    ORDER BY nama_lengkap
  `)
}

export async function getEventOptionsForCopy(currentEventId: number) {
  await ensureKepanitiaanSchema()
  return query<EventOption>(`
    SELECT e.id, e.nama, e.semester, e.tanggal_mulai, e.tanggal_selesai, ta.nama as tahun_ajaran_nama
    FROM ehb_event e
    JOIN tahun_ajaran ta ON ta.id = e.tahun_ajaran_id
    WHERE e.id <> ?
    ORDER BY e.id DESC
  `, [currentEventId])
}

export async function getPanitiaList(eventId: number) {
  await ensureKepanitiaanSchema()
  return query<PanitiaRow>(`
    SELECT id, ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan
    FROM ehb_panitia
    WHERE ehb_event_id = ?
    ORDER BY
      CASE tipe WHEN 'inti' THEN 0 ELSE 1 END,
      urutan,
      nama
  `, [eventId])
}

async function nextSeksiUrutan(eventId: number, seksiKey: string) {
  const row = await queryOne<{ max_urutan: number | null }>(`
    SELECT MAX(urutan) as max_urutan
    FROM ehb_panitia
    WHERE ehb_event_id = ? AND tipe = 'seksi' AND seksi_key = ?
  `, [eventId, seksiKey])
  return (row?.max_urutan ?? 0) + 1
}

export async function savePanitia(eventId: number, input: PanitiaInput, id?: number) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKepanitiaanSchema()

  const nama = input.nama.trim()
  if (!nama) return { error: 'Nama panitia wajib diisi' }

  if (input.tipe === 'inti') {
    if (!input.jabatan_key) return { error: 'Jabatan inti wajib dipilih' }
    const urutan = INTI_ORDER[input.jabatan_key] ?? 99
    const existing = await queryOne<{ id: number }>(`
      SELECT id FROM ehb_panitia
      WHERE ehb_event_id = ? AND tipe = 'inti' AND jabatan_key = ?
      LIMIT 1
    `, [eventId, input.jabatan_key])
    if (id) {
      await execute(`
        UPDATE ehb_panitia
        SET guru_id = ?, nama = ?, updated_at = datetime('now')
        WHERE id = ? AND ehb_event_id = ?
      `, [input.guru_id ?? null, nama, id, eventId])
    } else if (existing) {
      await execute(`
        UPDATE ehb_panitia
        SET guru_id = ?, nama = ?, urutan = ?, updated_at = datetime('now')
        WHERE id = ? AND ehb_event_id = ?
      `, [input.guru_id ?? null, nama, urutan, existing.id, eventId])
    } else {
      await execute(`
        INSERT INTO ehb_panitia (ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan)
        VALUES (?, 'inti', ?, NULL, NULL, ?, ?, ?)
      `, [eventId, input.jabatan_key, input.guru_id ?? null, nama, urutan])
    }
  } else {
    if (!input.seksi_key) return { error: 'Seksi wajib dipilih' }
    const peran = input.peran ?? 'anggota'
    const urutan = id ? undefined : await nextSeksiUrutan(eventId, input.seksi_key)
    if (id) {
      await execute(`
        UPDATE ehb_panitia
        SET peran = ?, guru_id = ?, nama = ?, updated_at = datetime('now')
        WHERE id = ? AND ehb_event_id = ?
      `, [peran, input.guru_id ?? null, nama, id, eventId])
    } else {
      await execute(`
        INSERT INTO ehb_panitia (ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan)
        VALUES (?, 'seksi', NULL, ?, ?, ?, ?, ?)
      `, [eventId, input.seksi_key, peran, input.guru_id ?? null, nama, urutan ?? 1])
    }
  }

  revalidatePath('/dashboard/ehb/kepanitiaan')
  revalidatePath('/dashboard/ehb/cetak')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_kepanitiaan',
    action: id ? 'update' : 'create',
    fiturHref: '/dashboard/ehb/kepanitiaan',
    logKind: id ? 'update' : 'create',
    entityType: 'ehb_panitia',
    entityId: id ? String(id) : String(eventId),
    entityLabel: nama,
    summary: `${id ? 'Memperbarui' : 'Menambahkan'} panitia ${nama}`,
    details: { event_id: eventId, tipe: input.tipe, jabatan_key: input.jabatan_key ?? null, seksi_key: input.seksi_key ?? null, peran: input.peran ?? null },
  })
  return { success: true }
}

export async function importPanitiaBatch(eventId: number, inputs: PanitiaInput[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKepanitiaanSchema()

  const cleanInputs = inputs
    .map(input => ({ ...input, nama: input.nama.trim() }))
    .filter(input => input.nama)

  if (cleanInputs.length === 0) return { error: 'Tidak ada data valid untuk diimpor' }

  let imported = 0

  for (const input of cleanInputs) {
    if (input.tipe === 'inti') {
      if (!input.jabatan_key) continue
      const urutan = INTI_ORDER[input.jabatan_key] ?? 99
      const existing = await queryOne<{ id: number }>(`
        SELECT id FROM ehb_panitia
        WHERE ehb_event_id = ? AND tipe = 'inti' AND jabatan_key = ?
        LIMIT 1
      `, [eventId, input.jabatan_key])

      if (existing) {
        await execute(`
          UPDATE ehb_panitia
          SET guru_id = ?, nama = ?, urutan = ?, updated_at = datetime('now')
          WHERE id = ? AND ehb_event_id = ?
        `, [input.guru_id ?? null, input.nama, urutan, existing.id, eventId])
      } else {
        await execute(`
          INSERT INTO ehb_panitia (ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan)
          VALUES (?, 'inti', ?, NULL, NULL, ?, ?, ?)
        `, [eventId, input.jabatan_key, input.guru_id ?? null, input.nama, urutan])
      }
      imported++
    } else {
      if (!input.seksi_key) continue
      const urutan = await nextSeksiUrutan(eventId, input.seksi_key)
      await execute(`
        INSERT INTO ehb_panitia (ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan)
        VALUES (?, 'seksi', NULL, ?, ?, ?, ?, ?)
      `, [eventId, input.seksi_key, input.peran ?? 'anggota', input.guru_id ?? null, input.nama, urutan])
      imported++
    }
  }

  revalidatePath('/dashboard/ehb/kepanitiaan')
  revalidatePath('/dashboard/ehb/cetak')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_kepanitiaan',
    action: 'create',
    fiturHref: '/dashboard/ehb/kepanitiaan',
    logKind: 'create',
    entityType: 'ehb_panitia_batch',
    entityId: String(eventId),
    entityLabel: 'Import panitia EHB',
    summary: `Import panitia EHB sebanyak ${imported} orang`,
    details: { event_id: eventId, imported },
  })
  return { success: true, imported }
}

export async function replacePanitiaBatch(eventId: number, inputs: PanitiaBatchItem[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKepanitiaanSchema()

  const cleanInputs = inputs
    .map(input => ({ ...input, nama: input.nama.trim() }))
    .filter(input => input.nama)

  await execute(`DELETE FROM ehb_panitia WHERE ehb_event_id = ?`, [eventId])

  if (cleanInputs.length > 0) {
    await batch(cleanInputs.map((input, index) => {
      if (input.tipe === 'inti') {
        return {
          sql: `
            INSERT INTO ehb_panitia (ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan)
            VALUES (?, 'inti', ?, NULL, NULL, ?, ?, ?)
          `,
          params: [
            eventId,
            input.jabatan_key ?? null,
            input.guru_id ?? null,
            input.nama,
            input.jabatan_key ? INTI_ORDER[input.jabatan_key] ?? index + 1 : index + 1,
          ],
        }
      }

      return {
        sql: `
          INSERT INTO ehb_panitia (ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan)
          VALUES (?, 'seksi', NULL, ?, ?, ?, ?, ?)
        `,
        params: [
          eventId,
          input.seksi_key ?? null,
          input.peran ?? 'anggota',
          input.guru_id ?? null,
          input.nama,
          index + 1,
        ],
      }
    }))
  }

  revalidatePath('/dashboard/ehb/kepanitiaan')
  revalidatePath('/dashboard/ehb/cetak')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_kepanitiaan',
    action: 'update',
    fiturHref: '/dashboard/ehb/kepanitiaan',
    logKind: 'update',
    entityType: 'ehb_panitia_batch',
    entityId: String(eventId),
    entityLabel: 'Replace panitia EHB',
    summary: `Mengganti susunan panitia EHB (${cleanInputs.length} baris)`,
    details: { event_id: eventId, total_rows: cleanInputs.length },
  })
  return { success: true, saved: cleanInputs.length }
}

export async function copyPanitiaFromEvent(targetEventId: number, sourceEventId: number) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKepanitiaanSchema()
  if (targetEventId === sourceEventId) return { error: 'Event sumber tidak boleh sama dengan event aktif' }

  const sourceRows = await query<PanitiaRow>(`
    SELECT id, ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan
    FROM ehb_panitia
    WHERE ehb_event_id = ?
    ORDER BY CASE tipe WHEN 'inti' THEN 0 ELSE 1 END, urutan, nama
  `, [sourceEventId])

  if (sourceRows.length === 0) return { error: 'Event sumber belum memiliki data panitia' }

  await execute(`DELETE FROM ehb_panitia WHERE ehb_event_id = ?`, [targetEventId])
  await batch(sourceRows.map(row => ({
    sql: `
      INSERT INTO ehb_panitia (ehb_event_id, tipe, jabatan_key, seksi_key, peran, guru_id, nama, urutan)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    params: [targetEventId, row.tipe, row.jabatan_key, row.seksi_key, row.peran, row.guru_id, row.nama, row.urutan],
  })))

  revalidatePath('/dashboard/ehb/kepanitiaan')
  revalidatePath('/dashboard/ehb/cetak')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_kepanitiaan',
    action: 'update',
    fiturHref: '/dashboard/ehb/kepanitiaan',
    logKind: 'update',
    entityType: 'ehb_panitia_copy',
    entityId: String(targetEventId),
    entityLabel: 'Copy panitia EHB',
    summary: `Menyalin panitia dari event ${sourceEventId}`,
    details: { target_event_id: targetEventId, source_event_id: sourceEventId, copied: sourceRows.length },
  })
  return { success: true, copied: sourceRows.length }
}

export async function deletePanitia(id: number, eventId: number) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  const target = await queryOne<{ nama: string }>('SELECT nama FROM ehb_panitia WHERE id = ? AND ehb_event_id = ?', [id, eventId])
  await execute(`DELETE FROM ehb_panitia WHERE id = ? AND ehb_event_id = ?`, [id, eventId])
  revalidatePath('/dashboard/ehb/kepanitiaan')
  revalidatePath('/dashboard/ehb/cetak')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_kepanitiaan',
    action: 'delete',
    fiturHref: '/dashboard/ehb/kepanitiaan',
    logKind: 'delete',
    entityType: 'ehb_panitia',
    entityId: String(id),
    entityLabel: target?.nama ?? `Panitia ${id}`,
    summary: `Menghapus panitia ${target?.nama ?? id}`,
  })
  return { success: true }
}

export async function reorderPanitia(eventId: number, ids: number[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  if (ids.length === 0) return { success: true }
  await batch(ids.map((id, index) => ({
    sql: `UPDATE ehb_panitia SET urutan = ?, updated_at = datetime('now') WHERE id = ? AND ehb_event_id = ?`,
    params: [index + 1, id, eventId],
  })))
  revalidatePath('/dashboard/ehb/kepanitiaan')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_kepanitiaan',
    action: 'update',
    fiturHref: '/dashboard/ehb/kepanitiaan',
    logKind: 'update',
    entityType: 'ehb_panitia_order',
    entityId: String(eventId),
    entityLabel: 'Urutan panitia EHB',
    summary: `Mengubah urutan ${ids.length} panitia EHB`,
    details: { total_ids: ids.length },
  })
  return { success: true }
}

export async function getPembuatSoalList(eventId: number) {
  await ensureKepanitiaanSchema()
  return query<PembuatSoalRow>(`
    WITH base AS (
      SELECT DISTINCT
        CASE WHEN m.nama LIKE '%Mutawassithah%' THEN 'kelas' ELSE 'marhalah' END as scope_type,
        CASE WHEN m.nama LIKE '%Mutawassithah%' THEN k.id ELSE CAST(m.id AS TEXT) END as scope_id,
        CASE WHEN m.nama LIKE '%Mutawassithah%' THEN k.nama_kelas ELSE m.nama END as scope_nama,
        m.id as marhalah_id,
        CASE WHEN m.nama LIKE '%Mutawassithah%' THEN k.id ELSE NULL END as kelas_id,
        m.urutan as marhalah_urutan,
        j.kitab_id as kitab_id,
        COALESCE(kt.mapel_id, j.mapel_id) as mapel_id,
        COALESCE(kt.nama_kitab, mp.nama, '-') as kitab_nama
      FROM ehb_jadwal j
      LEFT JOIN kitab kt ON kt.id = j.kitab_id
      LEFT JOIN mapel mp ON mp.id = COALESCE(kt.mapel_id, j.mapel_id)
      JOIN kelas k ON k.id = j.kelas_id
      JOIN marhalah m ON m.id = k.marhalah_id
      WHERE j.ehb_event_id = ?
    )
    SELECT
      b.scope_type,
      b.scope_id,
      b.scope_nama,
      b.marhalah_id,
      b.kelas_id,
      b.kitab_id,
      b.mapel_id,
      b.kitab_nama,
      ps.guru_id,
      COALESCE(dg.nama_lengkap, ps.nama_guru) as nama_guru
    FROM base b
    LEFT JOIN ehb_pembuat_soal_scope ps
      ON ps.ehb_event_id = ?
      AND ps.scope_type = b.scope_type
      AND ps.scope_id = b.scope_id
      AND (
        (b.kitab_id IS NOT NULL AND ps.kitab_id = b.kitab_id)
        OR (b.kitab_id IS NULL AND ps.kitab_id IS NULL AND ps.mapel_id = b.mapel_id)
      )
    LEFT JOIN data_guru dg ON dg.id = ps.guru_id
    ORDER BY b.marhalah_urutan, b.scope_nama, b.kitab_nama
  `, [eventId, eventId])
}

export async function savePembuatSoalBatch(eventId: number, inputs: PembuatSoalInput[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  await ensureKepanitiaanSchema()

  const kitabIds = Array.from(new Set(
    inputs.map(i => (i.kitab_id ? Number(i.kitab_id) : 0)).filter(id => Number.isInteger(id) && id > 0)
  ))
  const mapelByKitab = new Map<number, number | null>()
  if (kitabIds.length > 0) {
    const ph = kitabIds.map(() => '?').join(',')
    const rows = await query<{ id: number; mapel_id: number | null }>(
      `SELECT id, mapel_id FROM kitab WHERE id IN (${ph})`,
      kitabIds
    )
    rows.forEach(r => mapelByKitab.set(Number(r.id), r.mapel_id != null ? Number(r.mapel_id) : null))
  }

  const cleanInputsMap = new Map<string, {
    scope_type: 'marhalah' | 'kelas'
    scope_id: string
    scope_nama: string
    marhalah_id: number | null
    kelas_id: string | null
    kitab_id: number | null
    mapel_id: number | null
    guru_id: number | null
    nama_guru: string | null
  }>()

  inputs
    .map(input => {
      const kitabId = input.kitab_id ? Number(input.kitab_id) : null
      const mapelId = kitabId != null
        ? (mapelByKitab.get(kitabId) ?? (input.mapel_id ? Number(input.mapel_id) : null))
        : (input.mapel_id ? Number(input.mapel_id) : null)
      return {
        scope_type: input.scope_type,
        scope_id: input.scope_id.trim(),
        scope_nama: input.scope_nama.trim(),
        marhalah_id: input.marhalah_id ? Number(input.marhalah_id) : null,
        kelas_id: input.kelas_id?.trim() || null,
        kitab_id: kitabId,
        mapel_id: mapelId,
        guru_id: input.guru_id ? Number(input.guru_id) : null,
        nama_guru: input.nama_guru?.trim() || null,
      }
    })
    .filter(input => input.scope_id && input.scope_nama && (input.kitab_id || input.mapel_id) && (input.guru_id || input.nama_guru))
    .forEach(input => {
      const itemKey = input.kitab_id != null ? `k:${input.kitab_id}` : `m:${input.mapel_id}`
      cleanInputsMap.set(`${input.scope_type}:${input.scope_id}:${itemKey}`, input)
    })

  const cleanInputs = Array.from(cleanInputsMap.values())

  await execute(`DELETE FROM ehb_pembuat_soal_scope WHERE ehb_event_id = ?`, [eventId])
  if (cleanInputs.length > 0) {
    await batch(cleanInputs.map(input => ({
      sql: `
        INSERT INTO ehb_pembuat_soal_scope
          (ehb_event_id, scope_type, scope_id, scope_nama, marhalah_id, kelas_id, kitab_id, mapel_id, guru_id, nama_guru)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      params: [
        eventId,
        input.scope_type,
        input.scope_id,
        input.scope_nama,
        input.marhalah_id,
        input.kelas_id,
        input.kitab_id,
        input.mapel_id,
        input.guru_id,
        input.nama_guru,
      ],
    })))
  }

  revalidatePath('/dashboard/ehb/kepanitiaan')
  revalidatePath('/dashboard/ehb/keuangan')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_kepanitiaan',
    action: 'update',
    fiturHref: '/dashboard/ehb/kepanitiaan',
    logKind: 'update',
    entityType: 'ehb_pembuat_soal_batch',
    entityId: String(eventId),
    entityLabel: 'Pembuat soal EHB',
    summary: `Menyimpan ${cleanInputs.length} pembuat soal EHB`,
    details: { event_id: eventId, total_rows: cleanInputs.length },
  })
  return { success: true, saved: cleanInputs.length }
}

const INTI_ORDER: Record<string, number> = {
  ketua: 1,
  wakil_ketua: 2,
  sekretaris: 3,
  wakil_sekretaris: 4,
  bendahara: 5,
  wakil_bendahara: 6,
}
