'use server'

import { query, queryOne, execute, batch } from '@/lib/db'
import { getSession } from '@/lib/auth/session'
import { actorFromSession, logActivity } from '@/lib/activity-log'
import { revalidatePath } from 'next/cache'
import { formatDateKeyWib, parseDateKeyWib } from '../_date-utils'

// ──────────────────────────────────────────────────────────────────────────────
// EVENT EHB
// ──────────────────────────────────────────────────────────────────────────────

export async function getActiveEhbEvent() {
  return queryOne<any>(`
    SELECT e.*, ta.nama AS tahun_ajaran_nama
    FROM ehb_event e
    LEFT JOIN tahun_ajaran ta ON ta.id = e.tahun_ajaran_id
    WHERE e.is_active = 1
    ORDER BY e.id DESC
    LIMIT 1
  `)
}

export async function getAllEhbEvents() {
  return query<any>(`
    SELECT e.*, ta.nama AS tahun_ajaran_nama
    FROM ehb_event e
    LEFT JOIN tahun_ajaran ta ON ta.id = e.tahun_ajaran_id
    ORDER BY e.id DESC
  `)
}

export async function createEhbEvent(data: {
  tahunAjaranId: number
  semester: number
  nama: string
  tanggal_mulai: string
  tanggal_selesai: string
}) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  // Nonaktifkan event lama
  await execute(`UPDATE ehb_event SET is_active = 0`)

  await execute(
    `INSERT INTO ehb_event (tahun_ajaran_id, semester, nama, tanggal_mulai, tanggal_selesai, is_active) VALUES (?, ?, ?, ?, ?, 1)`,
    [data.tahunAjaranId, data.semester, data.nama, data.tanggal_mulai, data.tanggal_selesai]
  )
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'create',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'create',
    entityType: 'ehb_event',
    entityLabel: data.nama,
    summary: `Membuat event EHB ${data.nama}`,
    details: { tahun_ajaran_id: data.tahunAjaranId, semester: data.semester, tanggal_mulai: data.tanggal_mulai, tanggal_selesai: data.tanggal_selesai },
  })

  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

export async function setActiveEvent(eventId: number) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  await execute(`UPDATE ehb_event SET is_active = 0`)
  await execute(`UPDATE ehb_event SET is_active = 1 WHERE id = ?`, [eventId])
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'update',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'update',
    entityType: 'ehb_event',
    entityId: String(eventId),
    entityLabel: `Event ${eventId}`,
    summary: `Mengaktifkan event EHB ${eventId}`,
  })

  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

export async function deleteEhbEvent(eventId: number) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  // Hapus semua data terkait
  await execute(`DELETE FROM ehb_jadwal_pengawas WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_pengawas WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_plotting_santri WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_ruangan WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_jadwal WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_kelas_jam WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_sesi WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_event WHERE id = ?`, [eventId])
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'delete',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'delete',
    entityType: 'ehb_event',
    entityId: String(eventId),
    entityLabel: `Event ${eventId}`,
    summary: `Menghapus event EHB ${eventId}`,
  })

  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

// ──────────────────────────────────────────────────────────────────────────────
// SESI
// ──────────────────────────────────────────────────────────────────────────────

export async function getSesiList(eventId: number) {
  return query<any>(
    `SELECT * FROM ehb_sesi WHERE ehb_event_id = ? ORDER BY nomor_sesi`,
    [eventId]
  )
}

export interface SesiInput {
  id?: number
  nomor_sesi: number
  label: string
  jam_group: string
  waktu_mulai: string
  waktu_selesai: string
}

export async function saveSesiConfig(eventId: number, sesiList: SesiInput[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  if (!sesiList.length) return { error: 'Minimal 1 sesi' }

  try {
    const stmts: any[] = []
    
    // Ambil sesi lama dari database
    const oldSesi = await query<any>(`SELECT id FROM ehb_sesi WHERE ehb_event_id = ?`, [eventId])
    const oldIds = new Set(oldSesi.map(s => s.id))
    const currentIds = new Set(sesiList.map(s => s.id).filter(Boolean))
    
    // Cari ID yang dihapus
    const deletedIds = Array.from(oldIds).filter(id => !currentIds.has(id))
    if (deletedIds.length > 0) {
      // Hapus jadwal yang nempel di sesi ini biar gak foreign key error
      stmts.push({
        sql: `DELETE FROM ehb_jadwal WHERE ehb_event_id = ? AND sesi_id IN (${deletedIds.join(',')})`,
        params: [eventId]
      })
      stmts.push({
        sql: `DELETE FROM ehb_sesi WHERE ehb_event_id = ? AND id IN (${deletedIds.join(',')})`,
        params: [eventId]
      })
    }

    // Update / Insert
    sesiList.forEach(s => {
      if (s.id) {
        stmts.push({
          sql: `UPDATE ehb_sesi SET nomor_sesi = ?, label = ?, jam_group = ?, waktu_mulai = ?, waktu_selesai = ? WHERE id = ? AND ehb_event_id = ?`,
          params: [s.nomor_sesi, s.label, s.jam_group, s.waktu_mulai || '', s.waktu_selesai || '', s.id, eventId]
        })
      } else {
        stmts.push({
          sql: `INSERT INTO ehb_sesi (ehb_event_id, nomor_sesi, label, jam_group, waktu_mulai, waktu_selesai) VALUES (?, ?, ?, ?, ?, ?)`,
          params: [eventId, s.nomor_sesi, s.label, s.jam_group, s.waktu_mulai || '', s.waktu_selesai || '']
        })
      }
    })

    await batch(stmts)
    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_jadwal',
      action: 'update',
      fiturHref: '/dashboard/ehb/jadwal',
      logKind: 'update',
      entityType: 'ehb_sesi_batch',
      entityId: String(eventId),
      entityLabel: 'Konfigurasi sesi EHB',
      summary: `Menyimpan konfigurasi ${sesiList.length} sesi EHB`,
      details: { event_id: eventId, total_sesi: sesiList.length, deleted_ids: deletedIds.length },
    })
    revalidatePath('/dashboard/ehb/jadwal')
    return { success: true }
  } catch (e: any) {
    return { error: 'Gagal menyimpan: ' + e.message }
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// KELAS JAM GROUP
// ──────────────────────────────────────────────────────────────────────────────

export async function getKelasJamMapping(eventId: number) {
  return query<any>(`
    SELECT kjm.*, k.nama_kelas, m.nama AS marhalah_nama, m.urutan AS marhalah_urutan,
           k.jenis_kelamin
    FROM ehb_kelas_jam kjm
    JOIN kelas k ON k.id = kjm.kelas_id
    JOIN marhalah m ON m.id = k.marhalah_id
    WHERE kjm.ehb_event_id = ?
    ORDER BY m.urutan, k.nama_kelas
  `, [eventId])
}

// Ambil semua kelas aktif (dari tahun ajaran aktif) untuk dipilih admin
export async function getKelasAktifList() {
  return query<any>(`
    SELECT k.id, k.nama_kelas, k.jenis_kelamin, m.id AS marhalah_id, m.nama AS marhalah_nama, m.urutan AS marhalah_urutan,
           (
             SELECT COUNT(DISTINCT s.id)
             FROM riwayat_pendidikan rp
             JOIN santri s ON s.id = rp.santri_id
             WHERE rp.kelas_id = k.id
               AND rp.status_riwayat = 'aktif'
               AND (
                 s.status_global = 'aktif'
                 OR (s.status_global = 'nonaktif_sementara' AND s.kelas_sekolah = '9')
               )
           ) as jml_santri
    FROM kelas k
    JOIN tahun_ajaran ta ON ta.id = k.tahun_ajaran_id AND ta.is_active = 1
    JOIN marhalah m ON m.id = k.marhalah_id
    WHERE m.nama NOT LIKE '%Mutaqaddimah%'
    ORDER BY m.urutan, k.nama_kelas
  `)
}

export async function saveKelasJamMapping(
  eventId: number,
  mappings: { kelas_id: string; jam_group: string }[]
) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  await execute(`DELETE FROM ehb_kelas_jam WHERE ehb_event_id = ?`, [eventId])

  if (!mappings.length) return { success: true }

  const stmts = mappings.map(m => ({
    sql: `INSERT INTO ehb_kelas_jam (ehb_event_id, kelas_id, jam_group) VALUES (?, ?, ?)`,
    params: [eventId, m.kelas_id, m.jam_group]
  }))

  await batch(stmts)
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'update',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'update',
    entityType: 'ehb_kelas_jam_batch',
    entityId: String(eventId),
    entityLabel: 'Mapping kelas jam EHB',
    summary: `Menyimpan mapping jam untuk ${mappings.length} kelas`,
    details: { event_id: eventId, total_mapping: mappings.length },
  })
  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

// ──────────────────────────────────────────────────────────────────────────────
// JADWAL KITAB
// ──────────────────────────────────────────────────────────────────────────────

export async function getJadwalEhb(eventId: number) {
  return query<any>(`
    SELECT j.*, s.nomor_sesi, s.label AS sesi_label, s.jam_group,
           COALESCE(kt.nama_kitab, mp.nama, '-') AS kitab_nama,
           k.nama_kelas, m.nama AS marhalah_nama
    FROM ehb_jadwal j
    JOIN ehb_sesi s ON s.id = j.sesi_id
    LEFT JOIN kitab kt ON kt.id = j.kitab_id
    LEFT JOIN mapel mp ON mp.id = COALESCE(kt.mapel_id, j.mapel_id)
    JOIN kelas k ON k.id = j.kelas_id
    JOIN marhalah m ON m.id = k.marhalah_id
    WHERE j.ehb_event_id = ?
    ORDER BY j.tanggal, s.nomor_sesi, m.urutan, k.nama_kelas
  `, [eventId])
}

// Ambil tanggal-tanggal yang sudah ada di jadwal
export async function getTanggalJadwal(eventId: number) {
  const rows = await query<{ tanggal: string }>(`
    SELECT DISTINCT tanggal FROM ehb_jadwal WHERE ehb_event_id = ? ORDER BY tanggal
  `, [eventId])
  return rows.map(r => r.tanggal)
}

// Kitab aktif untuk pilihan jadwal (sesuai tahun ajaran event)
export async function getKitabAktifList(eventId?: number) {
  let tahunAjaranId: number | null = null
  if (eventId) {
    const evt = await queryOne<{ tahun_ajaran_id: number | null }>('SELECT tahun_ajaran_id FROM ehb_event WHERE id = ? LIMIT 1', [eventId])
    tahunAjaranId = evt?.tahun_ajaran_id ?? null
  }
  if (!tahunAjaranId) {
    const ta = await queryOne<{ id: number }>('SELECT id FROM tahun_ajaran WHERE is_active = 1 LIMIT 1')
    tahunAjaranId = ta?.id ?? null
  }
  if (!tahunAjaranId) return []
  return query<{ id: number; nama_kitab: string; marhalah_id: number | null; mapel_id: number | null }>(`
    SELECT id, nama_kitab, marhalah_id, mapel_id
    FROM kitab
    WHERE tahun_ajaran_id = ?
    ORDER BY nama_kitab ASC
  `, [tahunAjaranId])
}

// Tahun ajaran untuk create event
export async function getTahunAjaranList() {
  return query<any>(`SELECT * FROM tahun_ajaran ORDER BY id DESC`)
}

export interface JadwalItem {
  tanggal: string
  sesi_id: number
  kelas_id: string
  kitab_id: number
}

export async function saveJadwalEhb(eventId: number, items: JadwalItem[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  if (!items.length) return { error: 'Tidak ada jadwal' }

  const kitabIds = Array.from(new Set(items.map(i => Number(i.kitab_id)).filter(id => Number.isInteger(id) && id > 0)))
  const mapelByKitab = new Map<number, number | null>()
  if (kitabIds.length > 0) {
    const ph = kitabIds.map(() => '?').join(',')
    const rows = await query<{ id: number; mapel_id: number | null }>(
      `SELECT id, mapel_id FROM kitab WHERE id IN (${ph})`,
      kitabIds
    )
    rows.forEach(r => mapelByKitab.set(Number(r.id), r.mapel_id != null ? Number(r.mapel_id) : null))
  }

  const stmts = items.map(item => ({
    sql: `INSERT INTO ehb_jadwal (ehb_event_id, tanggal, sesi_id, kelas_id, kitab_id, mapel_id)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(ehb_event_id, tanggal, sesi_id, kelas_id) DO UPDATE SET
            kitab_id = excluded.kitab_id,
            mapel_id = excluded.mapel_id`,
    params: [eventId, item.tanggal, item.sesi_id, item.kelas_id, item.kitab_id, mapelByKitab.get(Number(item.kitab_id)) ?? null]
  }))

  await batch(stmts)
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'update',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'update',
    entityType: 'ehb_jadwal_batch',
    entityId: String(eventId),
    entityLabel: 'Jadwal EHB',
    summary: `Menyimpan ${items.length} slot jadwal EHB`,
    details: { event_id: eventId, total_items: items.length },
  })
  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

export async function hapusJadwalCell(eventId: number, tanggal: string, sesiId: number, kelasId: string) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  await execute(
    `DELETE FROM ehb_jadwal WHERE ehb_event_id = ? AND tanggal = ? AND sesi_id = ? AND kelas_id = ?`,
    [eventId, tanggal, sesiId, kelasId]
  )
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'delete',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'delete',
    entityType: 'ehb_jadwal',
    entityId: `${eventId}:${tanggal}:${sesiId}:${kelasId}`,
    entityLabel: 'Jadwal EHB',
    summary: `Menghapus satu slot jadwal EHB`,
    details: { tanggal, sesi_id: sesiId, kelas_id: kelasId },
  })
  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

export async function hapusJadwalCells(
  eventId: number,
  items: { tanggal: string; sesi_id: number; kelas_id: string }[]
) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }
  if (!items.length) return { success: true }

  const stmts = items.map(item => ({
    sql: `DELETE FROM ehb_jadwal WHERE ehb_event_id = ? AND tanggal = ? AND sesi_id = ? AND kelas_id = ?`,
    params: [eventId, item.tanggal, item.sesi_id, item.kelas_id],
  }))

  await batch(stmts)
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'delete',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'delete',
    entityType: 'ehb_jadwal_batch',
    entityId: String(eventId),
    entityLabel: 'Jadwal EHB',
    summary: `Menghapus ${items.length} slot jadwal EHB`,
    details: { total_items: items.length },
  })
  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

export async function hapusTanggal(eventId: number, tanggal: string) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  await execute(
    `DELETE FROM ehb_jadwal WHERE ehb_event_id = ? AND tanggal = ?`,
    [eventId, tanggal]
  )
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'delete',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'delete',
    entityType: 'ehb_tanggal_jadwal',
    entityId: `${eventId}:${tanggal}`,
    entityLabel: tanggal,
    summary: `Menghapus semua jadwal tanggal ${tanggal}`,
  })
  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

export async function updateTanggalJadwal(eventId: number, oldTanggal: string, newTanggal: string) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  if (!newTanggal) return { error: 'Tanggal baru tidak boleh kosong' }

  // Cek apakah tanggal baru sudah ada
  const existing = await queryOne(`SELECT id FROM ehb_jadwal WHERE ehb_event_id = ? AND tanggal = ? LIMIT 1`, [eventId, newTanggal])
  if (existing) return { error: 'Tanggal tersebut sudah memiliki jadwal' }

  await execute(
    `UPDATE ehb_jadwal SET tanggal = ? WHERE ehb_event_id = ? AND tanggal = ?`,
    [newTanggal, eventId, oldTanggal]
  )
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'update',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'update',
    entityType: 'ehb_tanggal_jadwal',
    entityId: `${eventId}:${oldTanggal}`,
    entityLabel: `${oldTanggal} -> ${newTanggal}`,
    summary: `Mengubah tanggal jadwal EHB`,
    details: { old_tanggal: oldTanggal, new_tanggal: newTanggal },
  })
  revalidatePath('/dashboard/ehb/jadwal')
  return { success: true }
}

export async function copyJadwalFromEvent(targetEventId: number, sourceEventId: number) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  if (targetEventId === sourceEventId) return { error: 'Tidak bisa copy ke event yang sama' }

  // 1. Bersihkan target event
  await execute(`DELETE FROM ehb_jadwal WHERE ehb_event_id = ?`, [targetEventId])
  await execute(`DELETE FROM ehb_kelas_jam WHERE ehb_event_id = ?`, [targetEventId])
  await execute(`DELETE FROM ehb_sesi WHERE ehb_event_id = ?`, [targetEventId])

  // 2. Copy Sesi
  const oldSesi = await query<any>(`SELECT * FROM ehb_sesi WHERE ehb_event_id = ? ORDER BY nomor_sesi`, [sourceEventId])
  const sesiMap = new Map<number, number>() // old_id -> new_id
  
  for (const s of oldSesi) {
    await execute(
      `INSERT INTO ehb_sesi (ehb_event_id, nomor_sesi, label, jam_group, waktu_mulai, waktu_selesai) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
      [targetEventId, s.nomor_sesi, s.label, s.jam_group, s.waktu_mulai, s.waktu_selesai]
    )
    // Di SQLite D1, result insert returning bisa diambil dari hasil query jika driver mendukung,
    // tapi karena D1 execute mungkin tidak return rows di sini secara konsisten,
    // mari kita query balik ID barunya.
    const inserted = await queryOne<any>(
      `SELECT id FROM ehb_sesi WHERE ehb_event_id = ? AND nomor_sesi = ?`, 
      [targetEventId, s.nomor_sesi]
    )
    if (inserted) {
      sesiMap.set(s.id, inserted.id)
    }
  }

  // 3. Copy Kelas Jam Mapping
  const oldMapping = await query<any>(`SELECT * FROM ehb_kelas_jam WHERE ehb_event_id = ?`, [sourceEventId])
  if (oldMapping.length > 0) {
    const mapStmts = oldMapping.map(m => ({
      sql: `INSERT INTO ehb_kelas_jam (ehb_event_id, kelas_id, jam_group) VALUES (?, ?, ?)`,
      params: [targetEventId, m.kelas_id, m.jam_group]
    }))
    await batch(mapStmts)
  }

  // 4. Copy Jadwal dengan mapping tanggal & kitab tahun ajaran target
  const oldJadwal = await query<any>(`
    SELECT j.*, kt.nama_kitab AS src_nama_kitab, kt.marhalah_id AS src_marhalah_id
    FROM ehb_jadwal j
    LEFT JOIN kitab kt ON kt.id = j.kitab_id
    WHERE j.ehb_event_id = ?
    ORDER BY j.tanggal
  `, [sourceEventId])
  if (oldJadwal.length > 0) {
    const [targetEvent, sourceEvent] = await Promise.all([
      queryOne<any>(`SELECT tanggal_mulai, tahun_ajaran_id FROM ehb_event WHERE id = ?`, [targetEventId]),
      queryOne<any>(`SELECT tahun_ajaran_id FROM ehb_event WHERE id = ?`, [sourceEventId]),
    ])
    const newDateObj = targetEvent?.tanggal_mulai ? parseDateKeyWib(targetEvent.tanggal_mulai) : new Date()

    const sameTA = Number(targetEvent?.tahun_ajaran_id || 0) === Number(sourceEvent?.tahun_ajaran_id || 0)
    const targetKitabLookup = new Map<string, { id: number; mapel_id: number | null }>()
    if (!sameTA && targetEvent?.tahun_ajaran_id) {
      const targetKitab = await query<{ id: number; nama_kitab: string; marhalah_id: number | null; mapel_id: number | null }>(
        'SELECT id, nama_kitab, marhalah_id, mapel_id FROM kitab WHERE tahun_ajaran_id = ?',
        [targetEvent.tahun_ajaran_id]
      )
      targetKitab.forEach(k => {
        targetKitabLookup.set(`${k.nama_kitab.toLowerCase().trim()}|||${k.marhalah_id}`, {
          id: Number(k.id),
          mapel_id: k.mapel_id != null ? Number(k.mapel_id) : null,
        })
      })
    }

    // Cari urutan tanggal unik dari event lama
    const oldDates = Array.from(new Set(oldJadwal.map((j: any) => j.tanggal))).sort()
    
    // Map old date ke new date (hari +1)
    const dateMap = new Map<string, string>()
    oldDates.forEach((oldDateStr, index) => {
      const mappedDate = new Date(newDateObj)
      mappedDate.setDate(mappedDate.getDate() + index)
      dateMap.set(oldDateStr as string, formatDateKeyWib(mappedDate))
    })

    const jadStmts = oldJadwal.map(j => {
      const newSesiId = sesiMap.get(j.sesi_id)
      const mappedTgl = dateMap.get(j.tanggal) || j.tanggal
      if (!newSesiId) return null

      let targetKitabId: number | null = j.kitab_id ?? null
      let targetMapelId: number | null = j.mapel_id ?? null
      if (!sameTA && j.src_nama_kitab) {
        const matched = targetKitabLookup.get(`${String(j.src_nama_kitab).toLowerCase().trim()}|||${j.src_marhalah_id}`)
        if (matched) {
          targetKitabId = matched.id
          targetMapelId = matched.mapel_id
        } else {
          targetKitabId = null
        }
      }

      if (targetKitabId == null && targetMapelId == null) return null

      return {
        sql: `INSERT INTO ehb_jadwal (ehb_event_id, tanggal, sesi_id, kelas_id, kitab_id, mapel_id) VALUES (?, ?, ?, ?, ?, ?)`,
        params: [targetEventId, mappedTgl, newSesiId, j.kelas_id, targetKitabId, targetMapelId]
      }
    }).filter(Boolean) as any[]
    
    if (jadStmts.length > 0) {
      await batch(jadStmts)
    }
  }

  revalidatePath('/dashboard/ehb/jadwal')
  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_jadwal',
    action: 'update',
    fiturHref: '/dashboard/ehb/jadwal',
    logKind: 'update',
    entityType: 'ehb_event_copy',
    entityId: String(targetEventId),
    entityLabel: `Copy event ${sourceEventId}`,
    summary: `Menyalin jadwal EHB dari event ${sourceEventId}`,
    details: { target_event_id: targetEventId, source_event_id: sourceEventId, sesi_copied: oldSesi.length, jadwal_copied: oldJadwal.length },
  })
  return { success: true }
}
