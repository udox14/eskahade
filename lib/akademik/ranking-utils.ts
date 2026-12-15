export type KejuaraanSumber = 'guru' | 'sekpen' | null
export type KejuaraanRank = 1 | 2 | 3

export type KejuaraanRow = {
  rank: KejuaraanRank
  sumber: KejuaraanSumber
  riwayat_pendidikan_id: string | null
  kelas_id: string
  kelas_nama: string
  tahun_ajaran_id: number | null
  tahun_ajaran: string | null
  marhalah_nama: string
  marhalah_urutan: number
  wali_kelas: string
  santri_nama: string
  nis: string
  asrama: string
  kamar: string
  jumlah: number | null
  rata: number | null
}

export type SantriKejuaraanOption = {
  id: string
  rp_id: string
  kelas_id: string
  kelas_nama: string
  nama: string
  nis: string
  asrama: string
  kamar: string
}

export type KelasKejuaraanMeta = {
  kelas_id: string
  kelas_nama: string
  tahun_ajaran_id: number | null
  tahun_ajaran: string | null
  marhalah_nama: string
  marhalah_urutan: number
  wali_kelas: string
}

export type ImportKejuaraanParsedItem = {
  baris: number
  sheet: string
  kelas_nama: string
  ranking_kelas: number
  santri_nama: string
  nis: string
}

export type ImportKejuaraanDiffItem = {
  baris: number
  sheet: string
  kelas_id: string
  kelas_nama: string
  ranking_kelas: KejuaraanRank
  new_riwayat_id: string
  new_santri_nama: string
  new_nis: string
  old_riwayat_id: string | null
  old_santri_nama: string | null
  old_nis: string | null
  action: 'insert' | 'update'
}

export type ImportKejuaraanDiffResult = {
  totalRows: number
  inserts: ImportKejuaraanDiffItem[]
  updates: ImportKejuaraanDiffItem[]
  unchangedCount: number
  skippedEmptyCount: number
  errors: string[]
  warnings: string[]
}

export type ExistingKejuaraanSlot = {
  riwayat_id: string
  nama: string
  nis: string
}

function normalizeLabel(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
}

function stripLeadingZeros(nis: string): string {
  return nis.replace(/^0+/, '') || '0'
}

export function isValidKejuaraanRank(rank: unknown): rank is KejuaraanRank {
  return rank === 1 || rank === 2 || rank === 3
}

export function parseOptionalNumber(
  raw: unknown
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, value: null }
  if (typeof raw === 'boolean') {
    return { ok: false, error: 'Nilai angka tidak valid.' }
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return { ok: false, error: 'Nilai bukan angka valid.' }
    if (raw < 0) return { ok: false, error: 'Nilai tidak boleh negatif.' }
    return { ok: true, value: raw }
  }

  const trimmed = String(raw).trim()
  if (trimmed === '' || trimmed === '-') return { ok: true, value: null }

  const normalized = trimmed.replace(',', '.')
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return { ok: false, error: `Format angka "${trimmed}" tidak valid.` }
  }
  const num = Number(normalized)
  if (!Number.isFinite(num)) {
    return { ok: false, error: `Nilai "${trimmed}" tidak valid.` }
  }
  if (num < 0) {
    return { ok: false, error: `Nilai "${trimmed}" tidak boleh negatif.` }
  }
  return { ok: true, value: num }
}

export function formatAsramaKamar(
  asrama: string | null | undefined,
  kamar: string | null | undefined
): string {
  const a = String(asrama ?? '').trim()
  const k = String(kamar ?? '').trim()
  if (a && k) return `${a}/ ${k}`
  if (a) return a
  if (k) return k
  return ''
}

export function formatRataDisplay(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return ''
  const num = Number(val)
  if (!Number.isFinite(num)) return ''
  return num.toFixed(2)
}

export function computeKejuaraanImportDiff(params: {
  items: ImportKejuaraanParsedItem[]
  kelasList: Pick<KelasKejuaraanMeta, 'kelas_id' | 'kelas_nama'>[]
  santriList: SantriKejuaraanOption[]
  existingSlots: Map<string, ExistingKejuaraanSlot>
}): ImportKejuaraanDiffResult {
  const { items, kelasList, santriList, existingSlots } = params

  const inserts: ImportKejuaraanDiffItem[] = []
  const updates: ImportKejuaraanDiffItem[] = []
  const errors: string[] = []
  const warnings: string[] = []

  if (!items.length) {
    errors.push('File Excel tidak berisi baris data kejuaraan.')
    return {
      totalRows: 0,
      inserts,
      updates,
      unchangedCount: 0,
      skippedEmptyCount: 0,
      errors,
      warnings,
    }
  }

  const kelasByName = new Map<string, Pick<KelasKejuaraanMeta, 'kelas_id' | 'kelas_nama'>[]>()
  for (const k of kelasList) {
    const key = normalizeLabel(k.kelas_nama)
    const list = kelasByName.get(key) ?? []
    list.push(k)
    kelasByName.set(key, list)
  }

  const santriByKelas = new Map<string, SantriKejuaraanOption[]>()
  for (const s of santriList) {
    const list = santriByKelas.get(s.kelas_id) ?? []
    list.push(s)
    santriByKelas.set(s.kelas_id, list)
  }

  const seenSlots = new Map<string, { baris: number; sheet: string }>()
  const seenRiwayat = new Map<string, { baris: number; sheet: string }>()
  let unchangedCount = 0
  let skippedEmptyCount = 0

  for (const it of items) {
    const kelasNameRaw = String(it.kelas_nama ?? '').trim()
    const namaRaw = String(it.santri_nama ?? '').trim()
    const nisRaw = String(it.nis ?? '').trim()
    const rankNum = Number(it.ranking_kelas)
    const loc = `Sheet "${it.sheet}" baris ${it.baris}`

    if (!kelasNameRaw && !namaRaw && !nisRaw) {
      continue
    }

    if (!isValidKejuaraanRank(rankNum)) {
      errors.push(`${loc}: Nilai Ranking "${String(it.ranking_kelas)}" harus 1, 2, atau 3.`)
      continue
    }

    if (!kelasNameRaw) {
      errors.push(`${loc}: Kolom Kelas kosong.`)
      continue
    }

    const matchedKelasList = kelasByName.get(normalizeLabel(kelasNameRaw)) ?? []
    if (matchedKelasList.length === 0) {
      errors.push(`${loc}: Kelas "${kelasNameRaw}" tidak ditemukan pada tahun ajaran ini.`)
      continue
    }
    if (matchedKelasList.length > 1) {
      errors.push(`${loc}: Nama kelas "${kelasNameRaw}" duplikat di tahun ajaran ini.`)
      continue
    }
    const matchedKelas = matchedKelasList[0]

    // Sel kosong -> jangan menghapus/menimpa data juara tersimpan.
    if (!namaRaw && !nisRaw) {
      skippedEmptyCount += 1
      continue
    }

    const slotKey = `${matchedKelas.kelas_id}:${rankNum}`
    const prevSlot = seenSlots.get(slotKey)
    if (prevSlot) {
      errors.push(
        `${loc}: Slot Juara ${rankNum} kelas ${matchedKelas.kelas_nama} duplikat dengan sheet "${prevSlot.sheet}" baris ${prevSlot.baris}.`
      )
      continue
    }
    seenSlots.set(slotKey, { baris: it.baris, sheet: it.sheet })

    const classStudents = santriByKelas.get(matchedKelas.kelas_id) ?? []
    let matchedStudent: SantriKejuaraanOption | undefined

    if (nisRaw) {
      const exactMatches = classStudents.filter(s => s.nis.trim() === nisRaw)
      if (exactMatches.length === 1) {
        matchedStudent = exactMatches[0]
      } else if (exactMatches.length === 0 && /^\d+$/.test(nisRaw)) {
        const stripped = stripLeadingZeros(nisRaw)
        const numMatches = classStudents.filter(
          s => /^\d+$/.test(s.nis.trim()) && stripLeadingZeros(s.nis.trim()) === stripped
        )
        if (numMatches.length === 1) matchedStudent = numMatches[0]
      }

      if (!matchedStudent) {
        errors.push(
          `${loc}: Santri dengan NIS "${nisRaw}" tidak ditemukan aktif di kelas ${matchedKelas.kelas_nama}.`
        )
        continue
      }

      if (namaRaw && normalizeLabel(matchedStudent.nama) !== normalizeLabel(namaRaw)) {
        warnings.push(
          `${loc}: NIS "${nisRaw}" milik "${matchedStudent.nama}", sedangkan kolom Nama berisi "${namaRaw}" (dicocokkan via NIS).`
        )
      }
    } else {
      const nameMatches = classStudents.filter(
        s => normalizeLabel(s.nama) === normalizeLabel(namaRaw)
      )
      if (nameMatches.length === 0) {
        errors.push(
          `${loc}: Santri "${namaRaw}" tidak ditemukan aktif di kelas ${matchedKelas.kelas_nama}.`
        )
        continue
      }
      if (nameMatches.length > 1) {
        errors.push(
          `${loc}: Nama "${namaRaw}" di kelas ${matchedKelas.kelas_nama} dimiliki ${nameMatches.length} santri. Isi kolom NIS untuk membedakan.`
        )
        continue
      }
      matchedStudent = nameMatches[0]
    }

    const prevStudentLoc = seenRiwayat.get(matchedStudent.rp_id)
    if (prevStudentLoc) {
      errors.push(
        `${loc}: Santri "${matchedStudent.nama}" (${matchedStudent.nis || '-'}) muncul ganda (sudah ada di sheet "${prevStudentLoc.sheet}" baris ${prevStudentLoc.baris}).`
      )
      continue
    }
    seenRiwayat.set(matchedStudent.rp_id, { baris: it.baris, sheet: it.sheet })

    const existing = existingSlots.get(slotKey)
    if (existing && existing.riwayat_id === matchedStudent.rp_id) {
      unchangedCount += 1
      continue
    }

    if (existing) {
      updates.push({
        baris: it.baris,
        sheet: it.sheet,
        kelas_id: matchedKelas.kelas_id,
        kelas_nama: matchedKelas.kelas_nama,
        ranking_kelas: rankNum,
        new_riwayat_id: matchedStudent.rp_id,
        new_santri_nama: matchedStudent.nama,
        new_nis: matchedStudent.nis,
        old_riwayat_id: existing.riwayat_id,
        old_santri_nama: existing.nama,
        old_nis: existing.nis,
        action: 'update',
      })
    } else {
      inserts.push({
        baris: it.baris,
        sheet: it.sheet,
        kelas_id: matchedKelas.kelas_id,
        kelas_nama: matchedKelas.kelas_nama,
        ranking_kelas: rankNum,
        new_riwayat_id: matchedStudent.rp_id,
        new_santri_nama: matchedStudent.nama,
        new_nis: matchedStudent.nis,
        old_riwayat_id: null,
        old_santri_nama: null,
        old_nis: null,
        action: 'insert',
      })
    }
  }

  return {
    totalRows: items.length,
    inserts,
    updates,
    unchangedCount,
    skippedEmptyCount,
    errors,
    warnings,
  }
}
