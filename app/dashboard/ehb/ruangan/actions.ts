'use server'

import { query, queryOne, execute, batch } from '@/lib/db'
import { getSession } from '@/lib/auth/session'
import { actorFromSession, logActivity } from '@/lib/activity-log'
import { revalidatePath } from 'next/cache'

// ──────────────────────────────────────────────────────────────────────────────
// RUANGAN
// ──────────────────────────────────────────────────────────────────────────────

export async function getRuanganList(eventId: number, jamGroup?: string) {
  if (jamGroup) {
      return query<any>(`
        SELECT 
          r.*,
          (SELECT COUNT(*) FROM ehb_plotting_santri p WHERE p.ruangan_id = r.id AND p.jam_group = ?) as total_peserta
        FROM ehb_ruangan r
        WHERE r.ehb_event_id = ?
        ORDER BY r.nomor_ruangan
      `, [jamGroup, eventId])
  } else {
      return query<any>(`
        SELECT 
          r.*,
          (SELECT COUNT(*) FROM ehb_plotting_santri p WHERE p.ruangan_id = r.id) as total_peserta
        FROM ehb_ruangan r
        WHERE r.ehb_event_id = ?
        ORDER BY r.nomor_ruangan
      `, [eventId])
  }
}

export async function getJamGroups(eventId: number) {
    return query<{jam_group: string}>(`SELECT DISTINCT jam_group FROM ehb_kelas_jam WHERE ehb_event_id = ? ORDER BY jam_group`, [eventId])
}

export async function addRuangan(eventId: number, data: { nomor_ruangan: number, nama_ruangan: string, kapasitas: number, jenis_kelamin: string }) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  try {
    await execute(`
      INSERT INTO ehb_ruangan (ehb_event_id, nomor_ruangan, nama_ruangan, kapasitas, jenis_kelamin)
      VALUES (?, ?, ?, ?, ?)
    `, [eventId, data.nomor_ruangan, data.nama_ruangan, data.kapasitas, data.jenis_kelamin])
    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_ruangan',
      action: 'create',
      fiturHref: '/dashboard/ehb/ruangan',
      logKind: 'create',
      entityType: 'ehb_ruangan',
      entityLabel: data.nama_ruangan,
      summary: `Menambahkan ruangan ${data.nama_ruangan}`,
      details: { event_id: eventId, nomor_ruangan: data.nomor_ruangan, kapasitas: data.kapasitas, jenis_kelamin: data.jenis_kelamin },
    })
    revalidatePath('/dashboard/ehb/ruangan')
    return { success: true }
  } catch (err: any) {
    if (err.message?.includes('UNIQUE')) return { error: 'Nomor ruangan sudah ada di event ini' }
    return { error: err.message }
  }
}

export async function addRuanganBulk(eventId: number, count: number, startNo: number, kapasitas: number, jenis_kelamin: string) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  try {
    const stmts = []
    for (let i = 0; i < count; i++) {
      const nomor_ruangan = startNo + i
      stmts.push({
        sql: `INSERT INTO ehb_ruangan (ehb_event_id, nomor_ruangan, nama_ruangan, kapasitas, jenis_kelamin) VALUES (?, ?, ?, ?, ?)`,
        params: [eventId, nomor_ruangan, `Ruang ${nomor_ruangan}`, kapasitas, jenis_kelamin]
      })
    }
    await batch(stmts)
    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_ruangan',
      action: 'create',
      fiturHref: '/dashboard/ehb/ruangan',
      logKind: 'create',
      entityType: 'ehb_ruangan_batch',
      entityId: String(eventId),
      entityLabel: 'Generate ruangan EHB',
      summary: `Menambahkan ${count} ruangan EHB`,
      details: { start_no: startNo, kapasitas, jenis_kelamin },
    })
    revalidatePath('/dashboard/ehb/ruangan')
    return { success: true }
  } catch (err: any) {
    if (err.message?.includes('UNIQUE')) return { error: 'Gagal generate. Ada bentrok dengan nomor ruangan yang sudah ada.' }
    return { error: err.message }
  }
}

export async function addRuanganImport(eventId: number, data: any[]) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  try {
    const stmts = data.map(item => ({
      sql: `INSERT INTO ehb_ruangan (ehb_event_id, nomor_ruangan, nama_ruangan, kapasitas, jenis_kelamin) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(ehb_event_id, nomor_ruangan) DO UPDATE SET 
            nama_ruangan = excluded.nama_ruangan, kapasitas = excluded.kapasitas, jenis_kelamin = excluded.jenis_kelamin`,
      params: [
        eventId, 
        parseInt(item['Nomor Ruangan']), 
        item['Nama Ruangan'] || `Ruang ${item['Nomor Ruangan']}`, 
        parseInt(item['Kapasitas']) || 20, 
        item['L/P'] === 'P' || item['L/P'] === 'Wanita' ? 'P' : 'L'
      ]
    }))
    await batch(stmts)
    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_ruangan',
      action: 'update',
      fiturHref: '/dashboard/ehb/ruangan',
      logKind: 'update',
      entityType: 'ehb_ruangan_batch',
      entityId: String(eventId),
      entityLabel: 'Import ruangan EHB',
      summary: `Import ruangan EHB sebanyak ${data.length} baris`,
      details: { total_rows: data.length },
    })
    revalidatePath('/dashboard/ehb/ruangan')
    return { success: true }
  } catch (err: any) {
    return { error: err.message }
  }
}

export async function updateRuangan(ruanganId: number, data: { nomor_ruangan: number, nama_ruangan: string, kapasitas: number, jenis_kelamin: string }) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  try {
    await execute(`
      UPDATE ehb_ruangan 
      SET nomor_ruangan = ?, nama_ruangan = ?, kapasitas = ?, jenis_kelamin = ?
      WHERE id = ?
    `, [data.nomor_ruangan, data.nama_ruangan, data.kapasitas, data.jenis_kelamin, ruanganId])
    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_ruangan',
      action: 'update',
      fiturHref: '/dashboard/ehb/ruangan',
      logKind: 'update',
      entityType: 'ehb_ruangan',
      entityId: String(ruanganId),
      entityLabel: data.nama_ruangan,
      summary: `Memperbarui ruangan ${data.nama_ruangan}`,
      details: { nomor_ruangan: data.nomor_ruangan, kapasitas: data.kapasitas, jenis_kelamin: data.jenis_kelamin },
    })
    revalidatePath('/dashboard/ehb/ruangan')
    return { success: true }
  } catch (err: any) {
    if (err.message?.includes('UNIQUE')) return { error: 'Nomor ruangan sudah dipakai' }
    return { error: err.message }
  }
}

export async function deleteRuangan(ruanganId: number) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  const target = await queryOne<{ nama_ruangan: string | null; nomor_ruangan: number | null }>(
    'SELECT nama_ruangan, nomor_ruangan FROM ehb_ruangan WHERE id = ?',
    [ruanganId]
  )
  if (!target) return { error: 'Ruangan tidak ditemukan atau sudah terhapus.' }

  const roomLabel = target.nama_ruangan?.trim() || `Ruangan ${target.nomor_ruangan ?? ruanganId}`

  // Cek apakah ada peserta yang sudah diplot
  const count = await queryOne<{ total: number }>(`SELECT COUNT(*) as total FROM ehb_plotting_santri WHERE ruangan_id = ?`, [ruanganId])
  if (count && count.total > 0) {
    return {
      error: `${roomLabel} tidak bisa dihapus karena masih berisi ${count.total} peserta. Keluarkan dulu peserta dari ruangan ini atau kosongkan dari menu Plotting Ruangan.`
    }
  }

  const jadwalPengawas = await queryOne<{ total: number }>(
    `SELECT COUNT(*) as total FROM ehb_jadwal_pengawas WHERE ruangan_id = ?`,
    [ruanganId]
  )

  // Bersihkan jadwal pengawas yang masih menunjuk ke ruangan ini agar tidak mentok FK.
  await execute(`DELETE FROM ehb_jadwal_pengawas WHERE ruangan_id = ?`, [ruanganId])

  try {
    await execute(`DELETE FROM ehb_ruangan WHERE id = ?`, [ruanganId])
  } catch (err: any) {
    const message = String(err?.message || '')
    if (message.includes('FOREIGN KEY')) {
      return { error: `${roomLabel} belum bisa dihapus karena masih dipakai data lain. Cek lagi plotting, absensi, atau jadwal yang masih terkait.` }
    }
    return { error: `Gagal menghapus ${roomLabel}: ${message || 'terjadi kesalahan sistem.'}` }
  }

  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_ruangan',
    action: 'delete',
    fiturHref: '/dashboard/ehb/ruangan',
    logKind: 'delete',
    entityType: 'ehb_ruangan',
    entityId: String(ruanganId),
    entityLabel: roomLabel,
    summary: `Menghapus ruangan ${roomLabel}`,
    details: { removed_jadwal_pengawas: jadwalPengawas?.total || 0 },
  })
  revalidatePath('/dashboard/ehb/ruangan')
  revalidatePath('/dashboard/ehb/pengawas')
  revalidatePath('/dashboard/ehb/pengawas/plotting')
  return { success: true }
}

export async function deleteAllRuangan(eventId: number) {
  const session = await getSession()
  if (!session) return { error: 'Unauthorized' }

  const totalRuangan = await queryOne<{ total: number }>(
    `SELECT COUNT(*) as total FROM ehb_ruangan WHERE ehb_event_id = ?`,
    [eventId]
  )
  if (!totalRuangan || totalRuangan.total === 0) {
    return { error: 'Belum ada ruangan yang bisa dihapus.' }
  }

  await execute(`DELETE FROM ehb_jadwal_pengawas WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_plotting_santri WHERE ehb_event_id = ?`, [eventId])
  await execute(`DELETE FROM ehb_ruangan WHERE ehb_event_id = ?`, [eventId])

  await logActivity({
    actor: actorFromSession(session),
    module: 'ehb_ruangan',
    action: 'delete',
    fiturHref: '/dashboard/ehb/ruangan',
    logKind: 'delete',
    entityType: 'ehb_ruangan_batch',
    entityId: String(eventId),
    entityLabel: 'Reset ruangan EHB',
    summary: `Menghapus semua ruangan EHB`,
    details: { total_ruangan: totalRuangan.total, reset_plotting: true, reset_jadwal_pengawas: true },
  })

  revalidatePath('/dashboard/ehb/ruangan')
  revalidatePath('/dashboard/ehb/ruangan/plotting')
  revalidatePath('/dashboard/ehb/pengawas')
  revalidatePath('/dashboard/ehb/pengawas/plotting')
  return { success: true, deleted: totalRuangan.total }
}

export async function getDeleteAllRuanganImpact(eventId: number) {
  const [ruangan, plotting, jadwalPengawas] = await Promise.all([
    queryOne<{ total: number }>(`SELECT COUNT(*) as total FROM ehb_ruangan WHERE ehb_event_id = ?`, [eventId]),
    queryOne<{ total: number }>(`SELECT COUNT(*) as total FROM ehb_plotting_santri WHERE ehb_event_id = ?`, [eventId]),
    queryOne<{ total: number }>(`SELECT COUNT(*) as total FROM ehb_jadwal_pengawas WHERE ehb_event_id = ?`, [eventId]),
  ])

  return {
    totalRuangan: ruangan?.total || 0,
    totalPlotting: plotting?.total || 0,
    totalJadwalPengawas: jadwalPengawas?.total || 0,
  }
}

// ──────────────────────────────────────────────────────────────────────────────
// RUANGAN DETAIL & PESERTA
// ──────────────────────────────────────────────────────────────────────────────

export async function getRuanganDetail(ruanganId: number) {
  const ruangan = await queryOne<any>(`SELECT * FROM ehb_ruangan WHERE id = ?`, [ruanganId])
  if (!ruangan) return null

  const peserta = await query<any>(`
    SELECT 
      p.*, 
      s.nama_lengkap, s.nis, s.kelas_sekolah, s.asrama, s.kamar,
      k.nama_kelas, m.nama AS marhalah_nama
    FROM ehb_plotting_santri p
    JOIN santri s ON s.id = p.santri_id
    JOIN riwayat_pendidikan rp ON rp.santri_id = s.id AND rp.status_riwayat = 'aktif'
    JOIN kelas k ON k.id = rp.kelas_id
    JOIN marhalah m ON m.id = k.marhalah_id
    WHERE p.ruangan_id = ?
    ORDER BY p.jam_group, p.nomor_kursi
  `, [ruanganId])

  return { ruangan, peserta }
}

export async function getActiveEventLight() {
  return queryOne<{ id: number, nama: string }>(`SELECT id, nama FROM ehb_event WHERE is_active = 1 LIMIT 1`)
}

// Untuk list pemindahan
export async function getOtherRuangan(eventId: number, currentRuanganId: number, jk: string) {
  return query<any>(`
    SELECT id, nomor_ruangan, nama_ruangan, kapasitas,
      (SELECT COUNT(*) FROM ehb_plotting_santri p WHERE p.ruangan_id = r.id) as terisi
    FROM ehb_ruangan r
    WHERE r.ehb_event_id = ? AND r.id != ? AND r.jenis_kelamin = ?
    ORDER BY r.nomor_ruangan
  `, [eventId, currentRuanganId, jk])
}

async function getNextAvailableSeat(ruanganId: number, jamGroup: string) {
  const room = await queryOne<{ id: number; kapasitas: number }>(
    `SELECT id, kapasitas FROM ehb_ruangan WHERE id = ?`,
    [ruanganId]
  )
  if (!room) return { error: 'Ruangan tujuan tidak ditemukan.' }

  const lastSeat = await queryOne<{ nomor_kursi: number | null }>(
    `SELECT MAX(nomor_kursi) AS nomor_kursi
     FROM ehb_plotting_santri
     WHERE ruangan_id = ? AND jam_group = ?`,
    [ruanganId, jamGroup]
  )
  return { seat: Number(lastSeat?.nomor_kursi || 0) + 1 }
}

// Untuk list pemindahan pada jam group aktif
export async function getOtherRuanganByJamGroup(eventId: number, currentRuanganId: number, jk: string, jamGroup: string) {
  return query<any>(`
    SELECT id, nomor_ruangan, nama_ruangan, kapasitas,
      (SELECT COUNT(*) FROM ehb_plotting_santri p WHERE p.ruangan_id = r.id AND p.jam_group = ?) as terisi
    FROM ehb_ruangan r
    WHERE r.ehb_event_id = ? AND r.jenis_kelamin = ?
    ORDER BY r.nomor_ruangan
  `, [jamGroup, eventId, jk])
}

export async function pindahSantri(santriId: string, eventId: number, targetRuanganId: number, newJamGroup: string, targetNomorKursi?: number) {
    const session = await getSession()
    if (!session) return { error: 'Unauthorized' }

    const current = await queryOne<{
      id: number
      ruangan_id: number
      nomor_kursi: number
      jam_group: string
    }>(
      `SELECT id, ruangan_id, nomor_kursi, jam_group
       FROM ehb_plotting_santri
       WHERE santri_id = ? AND ehb_event_id = ?`,
      [santriId, eventId]
    )
    if (!current) return { error: 'Data plotting santri tidak ditemukan.' }

    const targetRoom = await queryOne<{ id: number }>(
      `SELECT id FROM ehb_ruangan WHERE id = ? AND ehb_event_id = ?`,
      [targetRuanganId, eventId]
    )
    if (!targetRoom) return { error: 'Ruangan tujuan tidak ditemukan.' }

    let targetSeat = Number(targetNomorKursi || 0)
    if (!targetSeat || targetSeat < 1) {
      const nextSeat = await getNextAvailableSeat(targetRuanganId, newJamGroup)
      if ('error' in nextSeat) return { error: nextSeat.error }
      targetSeat = nextSeat.seat
    }

    if (current.ruangan_id === targetRuanganId && current.jam_group === newJamGroup && current.nomor_kursi === targetSeat) {
      return { success: true }
    }

    const targetOccupant = await queryOne<{
      id: number
      santri_id: string
      ruangan_id: number
      nomor_kursi: number
      jam_group: string
    }>(
      `SELECT id, santri_id, ruangan_id, nomor_kursi, jam_group
       FROM ehb_plotting_santri
       WHERE ehb_event_id = ? AND ruangan_id = ? AND jam_group = ? AND nomor_kursi = ? AND id != ?
       LIMIT 1`,
      [eventId, targetRuanganId, newJamGroup, targetSeat, current.id]
    )

    if (targetOccupant) {
      await batch([
        {
          sql: `UPDATE ehb_plotting_santri
                SET ruangan_id = ?, nomor_kursi = ?, jam_group = ?
                WHERE id = ?`,
          params: [targetRuanganId, targetSeat, newJamGroup, current.id],
        },
        {
          sql: `UPDATE ehb_plotting_santri
                SET ruangan_id = ?, nomor_kursi = ?, jam_group = ?
                WHERE id = ?`,
          params: [current.ruangan_id, current.nomor_kursi, current.jam_group, targetOccupant.id],
        },
      ])
    } else {
      await execute(`
          UPDATE ehb_plotting_santri
          SET ruangan_id = ?, nomor_kursi = ?, jam_group = ?
          WHERE id = ?
      `, [targetRuanganId, targetSeat, newJamGroup, current.id])
    }

    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_ruangan',
      action: 'update',
      fiturHref: '/dashboard/ehb/ruangan',
      logKind: 'update',
      entityType: 'ehb_plotting_santri',
      entityId: `${eventId}:${santriId}`,
      entityLabel: 'Pindah peserta EHB',
      summary: `Memindahkan posisi peserta EHB`,
      details: {
        santri_id: santriId,
        from_ruangan_id: current.ruangan_id,
        from_nomor_kursi: current.nomor_kursi,
        target_ruangan_id: targetRuanganId,
        target_nomor_kursi: targetSeat,
        jam_group: newJamGroup,
        swapped_with_santri_id: targetOccupant?.santri_id ?? null,
      },
    })

    revalidatePath('/dashboard/ehb/ruangan')
    return { success: true }
}

export async function hapusPeserta(plottingId: number) {
    const session = await getSession()
    if (!session) return { error: 'Unauthorized' }
    await execute(`DELETE FROM ehb_plotting_santri WHERE id = ?`, [plottingId])
    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_ruangan',
      action: 'delete',
      fiturHref: '/dashboard/ehb/ruangan',
      logKind: 'delete',
      entityType: 'ehb_plotting_santri',
      entityId: String(plottingId),
      entityLabel: 'Peserta ruangan EHB',
      summary: `Menghapus peserta dari ruangan EHB`,
    })
    revalidatePath('/dashboard/ehb/ruangan')
    return { success: true }
}

export async function cariSantriUnplotted(eventId: number, jk: string, keyword: string, jamGroup: string) {
    // Cari santri peserta EHB yang berjenis kelamin sesuai, dan BELUM diplot di event ini
    const q = String(keyword || '').trim()
    const searchClause = q ? 'AND (s.nama_lengkap LIKE ? OR s.nis LIKE ? OR k.nama_kelas LIKE ?)' : ''
    const params = q
      ? [eventId, jamGroup, jk, `%${q}%`, `%${q}%`, `%${q}%`, eventId]
      : [eventId, jamGroup, jk, eventId]

    return query<any>(`
        SELECT s.id, s.nama_lengkap, s.nis, k.nama_kelas
        FROM santri s
        JOIN riwayat_pendidikan rp ON rp.santri_id = s.id AND rp.status_riwayat = 'aktif'
        JOIN kelas k ON k.id = rp.kelas_id
        JOIN ehb_kelas_jam kj ON kj.kelas_id = rp.kelas_id AND kj.ehb_event_id = ? AND kj.jam_group = ?
        WHERE (
            s.status_global = 'aktif'
            OR (s.status_global = 'nonaktif_sementara' AND s.kelas_sekolah = '9')
          )
          AND s.jenis_kelamin = ? 
          ${searchClause}
          AND s.id NOT IN (SELECT santri_id FROM ehb_plotting_santri WHERE ehb_event_id = ?)
        ORDER BY k.nama_kelas, s.nama_lengkap
        LIMIT 50
    `, params)
}

export async function tambahPesertaManual(eventId: number, ruanganId: number, santriId: string, jamGroup: string) {
    const session = await getSession()
    if (!session) return { error: 'Unauthorized' }

    const duplicate = await queryOne<{ total: number }>(
      `SELECT COUNT(*) as total FROM ehb_plotting_santri WHERE ehb_event_id = ? AND santri_id = ?`,
      [eventId, santriId]
    )
    if ((duplicate?.total || 0) > 0) return { error: 'Santri ini sudah terplot di event EHB ini.' }

    const nextSeat = await getNextAvailableSeat(ruanganId, jamGroup)
    if ('error' in nextSeat) return { error: nextSeat.error }

    await execute(`
        INSERT INTO ehb_plotting_santri (ehb_event_id, ruangan_id, santri_id, nomor_kursi, jam_group)
        VALUES (?, ?, ?, ?, ?)
    `, [eventId, ruanganId, santriId, nextSeat.seat, jamGroup])
    await logActivity({
      actor: actorFromSession(session),
      module: 'ehb_ruangan',
      action: 'create',
      fiturHref: '/dashboard/ehb/ruangan',
      logKind: 'create',
      entityType: 'ehb_plotting_santri',
      entityId: `${eventId}:${santriId}`,
      entityLabel: 'Peserta ruangan EHB',
      summary: `Menambahkan peserta manual ke ruangan EHB`,
      details: { ruangan_id: ruanganId, santri_id: santriId, jam_group: jamGroup },
    })

    revalidatePath('/dashboard/ehb/ruangan')
    return { success: true }
}

// ──────────────────────────────────────────────────────────────────────────────
// CETAK DATA
// ──────────────────────────────────────────────────────────────────────────────

export async function getDataCetakRuangan(ruanganId: number) {
    const { ruangan, peserta } = await getRuanganDetail(ruanganId) || {}
    if (!ruangan) return null
    
    // Group peserta by jam_group
    const grouped: Record<string, any[]> = {}
    if (peserta) {
        peserta.forEach((p: any) => {
            if (!grouped[p.jam_group]) grouped[p.jam_group] = []
            grouped[p.jam_group].push({
                no_kursi: p.nomor_kursi,
                no_peserta: `${String(ruangan.nomor_ruangan).padStart(2, '0')}-${String(p.nomor_kursi).padStart(2, '0')}`,
                nama: p.nama_lengkap,
                kelas: p.nama_kelas,
                marhalah: p.marhalah_nama
            })
        })
    }
    
    return { ruangan, peserta: grouped }
}

export async function getSesiListForRuangan(eventId: number) {
    return query<any>(`SELECT id, nomor_sesi, label, jam_group FROM ehb_sesi WHERE ehb_event_id = ? ORDER BY nomor_sesi`, [eventId])
}

export async function getDataBlankoAbsensi(ruanganId: number, sesiId: number) {
    const ruangan = await queryOne<any>(`SELECT * FROM ehb_ruangan WHERE id = ?`, [ruanganId])
    if (!ruangan) return null

    const sesi = await queryOne<any>(`SELECT * FROM ehb_sesi WHERE id = ?`, [sesiId])
    if (!sesi) return null

    // Ambil peserta untuk jam_group sesi ini
    const peserta = await query<any>(`
        SELECT 
            p.nomor_kursi,
            s.nama_lengkap, s.asrama, s.kamar,
            k.id as kelas_id, k.nama_kelas
        FROM ehb_plotting_santri p
        JOIN santri s ON s.id = p.santri_id
        JOIN riwayat_pendidikan rp ON rp.santri_id = s.id AND rp.status_riwayat = 'aktif'
        JOIN kelas k ON k.id = rp.kelas_id
        WHERE p.ruangan_id = ? AND p.jam_group = ?
        ORDER BY p.nomor_kursi
    `, [ruanganId, sesi.jam_group])

    // Ambil kitab untuk setiap kelas peserta pada sesi ini
    const jadwalList = await query<any>(`
        SELECT j.kelas_id, j.tanggal, COALESCE(kt.nama_kitab, m.nama, '-') as kitab_nama
        FROM ehb_jadwal j
        LEFT JOIN kitab kt ON kt.id = j.kitab_id
        LEFT JOIN mapel m ON m.id = COALESCE(kt.mapel_id, j.mapel_id)
        WHERE j.sesi_id = ? AND j.kelas_id IN (
            SELECT DISTINCT k.id
            FROM ehb_plotting_santri p
            JOIN riwayat_pendidikan rp ON rp.santri_id = p.santri_id AND rp.status_riwayat = 'aktif'
            JOIN kelas k ON k.id = rp.kelas_id
            WHERE p.ruangan_id = ? AND p.jam_group = ?
        )
        ORDER BY j.tanggal
    `, [sesiId, ruanganId, sesi.jam_group])

    // Map the jadwal to each student
    const jadwalPerKelas: Record<string, string[]> = {}
    jadwalList.forEach((j: any) => {
        if (!jadwalPerKelas[j.kelas_id]) jadwalPerKelas[j.kelas_id] = []
        jadwalPerKelas[j.kelas_id].push(j.kitab_nama)
    })

    const finalPeserta = peserta.map((p: any) => {
        return {
            no_kursi: p.nomor_kursi,
            no_peserta: `${String(ruangan.nomor_ruangan).padStart(2, '0')}-${String(p.nomor_kursi).padStart(2, '0')}`,
            nama: p.nama_lengkap,
            asrama_kamar: `${(p.asrama||'').substring(0,3).toUpperCase()}/${p.kamar||'-'}`,
            kelas: p.nama_kelas,
            kitab: jadwalPerKelas[p.kelas_id] || []
        }
    })

    // Cari max kitab count to draw columns
    let maxKitab = 0
    Object.values(jadwalPerKelas).forEach(m => {
        if (m.length > maxKitab) maxKitab = m.length
    })

    return { ruangan, sesi, peserta: finalPeserta, maxKitab }
}
