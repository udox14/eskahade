import {
  KEPRIBADIAN_FIELDS,
  type KepribadianCode,
} from './kepribadian'

export type LegerKitabCol = {
  id: string
  kitab_id: number
  mapel_id: number | null
  nama: string
  mapel_nama?: string | null
}

export type LegerKelasMeta = {
  id: string
  nama_kelas: string
  marhalah_nama: string
  tahun_ajaran_nama: string
  wali_kelas_nama: string
}

export type LegerSiswaRow = {
  id: string
  riwayat_id: string
  nis: string
  nama: string
  nilai: Record<string, number | null>
  jumlah: number
  rata: number
  predikat: string
  rank: number | string
}

export type ExcelImportChangeItem = {
  baris: number
  riwayat_id: string
  nis: string
  nama: string
  kategori: 'akademik' | 'kepribadian' | 'catatan'
  key: string
  kolom: string
  nilaiLama: string
  nilaiBaru: string
}

export type ExcelImportInsertItem = {
  baris: number
  riwayat_id: string
  nis: string
  nama: string
  kategori: 'akademik' | 'kepribadian' | 'catatan'
  key: string
  kolom: string
  nilaiBaru: string
}

export type ExcelCellStatus =
  | 'insert'
  | 'update'
  | 'unchanged'
  | 'skipped-empty'
  | 'empty'
  | 'error'

export type ExcelImportPreviewRow = {
  baris: number
  riwayat_id: string | null
  nis: string
  nama: string
  matched: boolean
  nilai: Record<
    string,
    {
      value: number | null
      raw?: string
      status: ExcelCellStatus
      oldValue?: number | null
    }
  >
  kepribadian: Record<
    string,
    {
      value: string
      status: ExcelCellStatus
      oldValue?: string
    }
  >
  catatan: {
    value: string
    status: ExcelCellStatus
    oldValue?: string
  }
}

export type ExcelImportDiffResult = {
  totalRows: number
  matchedSantriCount: number
  inserts: ExcelImportInsertItem[]
  updates: ExcelImportChangeItem[]
  unchangedCount: number
  skippedEmptyCount: number
  warnings: string[]
  errors: string[]
  previewRows: ExcelImportPreviewRow[]
  hasAkademikCols: boolean
  hasKepribadianCols: boolean
  hasCatatanCol: boolean
}

export type ExistingAkhlakCodes = {
  kedisiplinan: KepribadianCode
  ibadah: KepribadianCode
  kesopanan: KepribadianCode
  kebersihan: KepribadianCode
  kemandirian: KepribadianCode
}

const IGNORED_INFO_HEADERS = new Set([
  'NO',
  'NO.',
  'NIS',
  'NAMA',
  'NAMA SANTRI',
  'KELAS',
  'MARHALAH',
  'JUMLAH',
  'JML',
  'RATA-RATA',
  'RATA',
  'RANK',
  'RANKING',
  'PREDIKAT',
])

export function normalizeExcelHeader(header: string): string {
  return String(header ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase()
}

export function sanitizeDigitNilai(raw: string): string {
  const digits = String(raw ?? '').replace(/\D/g, '')
  if (!digits) return ''
  const clamped = Math.max(0, Math.min(100, Number(digits)))
  return String(clamped)
}

export function normalizeNilaiInput(value: unknown): number | null {
  if (value === '' || value === null || value === undefined) return null
  if (typeof value === 'boolean') return null
  const text = typeof value === 'string' ? value.trim().replace(',', '.') : value
  if (text === '') return null
  const n = Number(text)
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.min(100, Math.trunc(n)))
}

export function parseStrictNilaiCell(
  value: unknown
): { ok: true; value: number | null } | { ok: false; error: string } {
  if (value === null || value === undefined) return { ok: true, value: null }
  if (typeof value === 'boolean') {
    return { ok: false, error: 'Nilai tidak valid (boolean).' }
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return { ok: false, error: 'Nilai bukan angka valid.' }
    if (value < 0 || value > 100) {
      return { ok: false, error: `Nilai ${value} di luar rentang 0–100.` }
    }
    return { ok: true, value: Math.round(value) }
  }

  const trimmed = String(value).trim()
  if (trimmed === '' || trimmed === '-') return { ok: true, value: null }
  const normalized = trimmed.replace(',', '.')
  if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
    return { ok: false, error: `Nilai "${trimmed}" harus berupa angka 0–100.` }
  }
  const num = Number(normalized)
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    return { ok: false, error: `Nilai "${trimmed}" harus antara 0 sampai 100.` }
  }
  return { ok: true, value: Math.round(num) }
}

export function parseKepribadianCodeInput(
  raw: unknown
): { ok: true; code: KepribadianCode | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, code: null }
  const trimmed = String(raw).trim()
  if (trimmed === '' || trimmed === '-') return { ok: true, code: null }

  const match = trimmed.match(/^([A-Ea-e])(?:\s*[-–:].*)?$/)
  if (!match) {
    return { ok: false, error: `Predikat "${trimmed}" harus berupa huruf A–E.` }
  }
  return { ok: true, code: match[1].toUpperCase() as KepribadianCode }
}

export function getPredikatNilai(rata: number): string {
  if (rata >= 86) return 'Mumtaz'
  if (rata >= 76) return 'Jayyid Jiddan'
  if (rata >= 66) return 'Jayyid'
  if (rata >= 56) return 'Maqbul'
  return 'Dhoif'
}

export function hitungRingkasanSiswa(
  nilai: Record<string, number | null | undefined>,
  kitabCols: Pick<LegerKitabCol, 'id'>[]
): { jumlah: number; rata: number; predikat: string } {
  let jumlah = 0
  for (const k of kitabCols) {
    const v = nilai?.[k.id]
    if (typeof v === 'number' && Number.isFinite(v)) {
      jumlah += v
    }
  }
  const divisor = kitabCols.length
  const rata = divisor > 0 ? Number((jumlah / divisor).toFixed(2)) : 0
  const predikat = divisor > 0 ? getPredikatNilai(rata) : '-'
  return { jumlah, rata, predikat }
}

function normalizeNisString(val: unknown): string {
  if (val === null || val === undefined) return ''
  return String(val).trim()
}

function stripLeadingZeros(nis: string): string {
  return nis.replace(/^0+/, '') || '0'
}

export function computeExcelImportDiff(params: {
  rows: Record<string, unknown>[]
  santriList: { riwayat_id: string; nis: string; nama: string }[]
  kitabCols: LegerKitabCol[]
  existingNilai: Map<string, number>
  existingAkhlak: Map<string, ExistingAkhlakCodes>
  existingCatatan: Map<string, string>
}): ExcelImportDiffResult {
  const {
    rows,
    santriList,
    kitabCols,
    existingNilai,
    existingAkhlak,
    existingCatatan,
  } = params

  const inserts: ExcelImportInsertItem[] = []
  const updates: ExcelImportChangeItem[] = []
  const errors: string[] = []
  const warnings: string[] = []
  const previewRows: ExcelImportPreviewRow[] = []

  if (!rows.length) {
    errors.push('File Excel tidak memiliki baris data.')
    return {
      totalRows: 0,
      matchedSantriCount: 0,
      inserts,
      updates,
      unchangedCount: 0,
      skippedEmptyCount: 0,
      warnings,
      errors,
      previewRows,
      hasAkademikCols: false,
      hasKepribadianCols: false,
      hasCatatanCol: false,
    }
  }

  // Build NIS lookup maps
  const santriByNis = new Map<string, { riwayat_id: string; nis: string; nama: string }>()
  const santriByNumericNis = new Map<string, { riwayat_id: string; nis: string; nama: string }[]>()
  for (const s of santriList) {
    const nis = normalizeNisString(s.nis)
    if (!nis) continue
    santriByNis.set(nis, s)
    if (/^\d+$/.test(nis)) {
      const stripped = stripLeadingZeros(nis)
      const list = santriByNumericNis.get(stripped) || []
      list.push(s)
      santriByNumericNis.set(stripped, list)
    }
  }

  // Build recognized header maps
  const kitabByHeader = new Map<string, LegerKitabCol>()
  for (const k of kitabCols) {
    kitabByHeader.set(normalizeExcelHeader(k.nama), k)
  }

  const kepribadianByHeader = new Map<string, (typeof KEPRIBADIAN_FIELDS)[number]>()
  for (const f of KEPRIBADIAN_FIELDS) {
    kepribadianByHeader.set(normalizeExcelHeader(f.label), f)
    kepribadianByHeader.set(normalizeExcelHeader(f.key), f)
  }

  const CATATAN_HEADERS = new Set(['CATATAN WALI KELAS', 'CATATAN_WALI_KELAS'])

  // Scan all headers present in uploaded rows
  const allHeadersSet = new Set<string>()
  for (const row of rows) {
    for (const rawKey of Object.keys(row || {})) {
      const norm = normalizeExcelHeader(rawKey)
      if (!norm) continue
      if (norm.startsWith('__EMPTY')) {
        const val = row[rawKey]
        if (val === null || val === undefined || String(val).trim() === '') continue
      }
      allHeadersSet.add(norm)
    }
  }

  const presentKitabCols = kitabCols.filter(k => allHeadersSet.has(normalizeExcelHeader(k.nama)))
  const presentKepribadianFields = KEPRIBADIAN_FIELDS.filter(
    f =>
      allHeadersSet.has(normalizeExcelHeader(f.label)) ||
      allHeadersSet.has(normalizeExcelHeader(f.key))
  )
  const hasCatatanCol = Array.from(allHeadersSet).some(h => CATATAN_HEADERS.has(h))

  for (const header of allHeadersSet) {
    if (
      IGNORED_INFO_HEADERS.has(header) ||
      kitabByHeader.has(header) ||
      kepribadianByHeader.has(header) ||
      CATATAN_HEADERS.has(header)
    ) {
      continue
    }
    warnings.push(`Kolom "${header}" tidak cocok dengan kitab kelas/kolom template dan diabaikan.`)
  }

  if (
    presentKitabCols.length === 0 &&
    presentKepribadianFields.length === 0 &&
    !hasCatatanCol
  ) {
    errors.push(
      'Tidak ada kolom nilai kitab, kepribadian, atau catatan wali kelas yang cocok dengan template kelas ini.'
    )
  }

  const seenRiwayatBaris = new Map<string, number>()
  let matchedSantriCount = 0
  let unchangedCount = 0
  let skippedEmptyCount = 0

  rows.forEach((rawRow, idx) => {
    const baris = idx + 2
    const normMap = new Map<string, unknown>()
    for (const [k, v] of Object.entries(rawRow || {})) {
      const nk = normalizeExcelHeader(k)
      if (!nk) continue
      if (!normMap.has(nk) || (normMap.get(nk) === '' && v !== '')) {
        normMap.set(nk, v)
      }
    }

    const nis = normalizeNisString(normMap.get('NIS'))
    const namaExcel = normalizeNisString(normMap.get('NAMA SANTRI') ?? normMap.get('NAMA'))

    const hasAnyValue = Array.from(normMap.values()).some(
      v => v !== null && v !== undefined && String(v).trim() !== ''
    )
    if (!hasAnyValue) return

    let matched = nis ? santriByNis.get(nis) : undefined
    if (!matched && nis && /^\d+$/.test(nis)) {
      const candidates = santriByNumericNis.get(stripLeadingZeros(nis)) || []
      if (candidates.length === 1) {
        matched = candidates[0]
      }
    }

    const previewRow: ExcelImportPreviewRow = {
      baris,
      riwayat_id: matched?.riwayat_id ?? null,
      nis: matched?.nis ?? (nis || '-'),
      nama: matched?.nama ?? (namaExcel || '-'),
      matched: Boolean(matched),
      nilai: {},
      kepribadian: {},
      catatan: { value: '', status: 'empty' },
    }

    if (!nis) {
      errors.push(`Baris ${baris}: Kolom NIS kosong.`)
      previewRows.push(previewRow)
      return
    }

    if (!matched) {
      errors.push(`Baris ${baris}: NIS '${nis}' tidak ditemukan di kelas ini.`)
      previewRows.push(previewRow)
      return
    }

    const prevBaris = seenRiwayatBaris.get(matched.riwayat_id)
    if (prevBaris !== undefined) {
      errors.push(`Baris ${baris}: NIS '${nis}' (${matched.nama}) duplikat dengan baris ${prevBaris}.`)
      previewRow.matched = false
      previewRows.push(previewRow)
      return
    }
    seenRiwayatBaris.set(matched.riwayat_id, baris)
    matchedSantriCount += 1

    // 1. Akademik kitab
    for (const k of presentKitabCols) {
      const rawCell = normMap.get(normalizeExcelHeader(k.nama))
      const parsed = parseStrictNilaiCell(rawCell)
      const oldVal = existingNilai.get(`${matched.riwayat_id}:${k.id}`)

      if (!parsed.ok) {
        errors.push(`Baris ${baris} (${matched.nama}) kolom "${k.nama}": ${parsed.error}`)
        previewRow.nilai[k.id] = {
          value: null,
          raw: String(rawCell ?? ''),
          status: 'error',
          oldValue: oldVal ?? null,
        }
        continue
      }

      if (parsed.value === null) {
        if (oldVal !== undefined) {
          skippedEmptyCount += 1
          previewRow.nilai[k.id] = {
            value: oldVal,
            status: 'skipped-empty',
            oldValue: oldVal,
          }
        } else {
          previewRow.nilai[k.id] = { value: null, status: 'empty', oldValue: null }
        }
        continue
      }

      if (oldVal === undefined) {
        inserts.push({
          baris,
          riwayat_id: matched.riwayat_id,
          nis: matched.nis,
          nama: matched.nama,
          kategori: 'akademik',
          key: k.id,
          kolom: k.nama,
          nilaiBaru: String(parsed.value),
        })
        previewRow.nilai[k.id] = { value: parsed.value, status: 'insert', oldValue: null }
      } else if (oldVal === parsed.value) {
        unchangedCount += 1
        previewRow.nilai[k.id] = { value: parsed.value, status: 'unchanged', oldValue: oldVal }
      } else {
        updates.push({
          baris,
          riwayat_id: matched.riwayat_id,
          nis: matched.nis,
          nama: matched.nama,
          kategori: 'akademik',
          key: k.id,
          kolom: k.nama,
          nilaiLama: String(oldVal),
          nilaiBaru: String(parsed.value),
        })
        previewRow.nilai[k.id] = { value: parsed.value, status: 'update', oldValue: oldVal }
      }
    }

    // 2. Kepribadian
    const existingAkhlakRow = existingAkhlak.get(matched.riwayat_id)
    for (const f of presentKepribadianFields) {
      const labelHeader = normalizeExcelHeader(f.label)
      const keyHeader = normalizeExcelHeader(f.key)
      const rawCell = normMap.has(labelHeader) ? normMap.get(labelHeader) : normMap.get(keyHeader)
      const parsed = parseKepribadianCodeInput(rawCell)
      const oldCode = existingAkhlakRow?.[f.key]

      if (!parsed.ok) {
        errors.push(`Baris ${baris} (${matched.nama}) kolom "${f.label}": ${parsed.error}`)
        previewRow.kepribadian[f.key] = {
          value: String(rawCell ?? ''),
          status: 'error',
          oldValue: oldCode,
        }
        continue
      }

      if (parsed.code === null) {
        if (oldCode !== undefined) {
          skippedEmptyCount += 1
          previewRow.kepribadian[f.key] = {
            value: oldCode,
            status: 'skipped-empty',
            oldValue: oldCode,
          }
        } else {
          previewRow.kepribadian[f.key] = { value: '', status: 'empty' }
        }
        continue
      }

      if (oldCode === undefined) {
        inserts.push({
          baris,
          riwayat_id: matched.riwayat_id,
          nis: matched.nis,
          nama: matched.nama,
          kategori: 'kepribadian',
          key: f.key,
          kolom: f.label,
          nilaiBaru: parsed.code,
        })
        previewRow.kepribadian[f.key] = { value: parsed.code, status: 'insert' }
      } else if (oldCode === parsed.code) {
        unchangedCount += 1
        previewRow.kepribadian[f.key] = { value: parsed.code, status: 'unchanged', oldValue: oldCode }
      } else {
        updates.push({
          baris,
          riwayat_id: matched.riwayat_id,
          nis: matched.nis,
          nama: matched.nama,
          kategori: 'kepribadian',
          key: f.key,
          kolom: f.label,
          nilaiLama: oldCode,
          nilaiBaru: parsed.code,
        })
        previewRow.kepribadian[f.key] = {
          value: parsed.code,
          status: 'update',
          oldValue: oldCode,
        }
      }
    }

    // 3. Catatan Wali Kelas
    if (hasCatatanCol) {
      const rawCat = normMap.get('CATATAN WALI KELAS') ?? normMap.get('CATATAN_WALI_KELAS')
      const newCat = String(rawCat ?? '').trim()
      const oldCat = (existingCatatan.get(matched.riwayat_id) ?? '').trim()

      if (newCat === '') {
        if (oldCat !== '') {
          skippedEmptyCount += 1
          previewRow.catatan = { value: oldCat, status: 'skipped-empty', oldValue: oldCat }
        } else {
          previewRow.catatan = { value: '', status: 'empty', oldValue: '' }
        }
      } else if (oldCat === '') {
        inserts.push({
          baris,
          riwayat_id: matched.riwayat_id,
          nis: matched.nis,
          nama: matched.nama,
          kategori: 'catatan',
          key: 'catatan_wali_kelas',
          kolom: 'Catatan Wali Kelas',
          nilaiBaru: newCat,
        })
        previewRow.catatan = { value: newCat, status: 'insert', oldValue: '' }
      } else if (oldCat === newCat) {
        unchangedCount += 1
        previewRow.catatan = { value: newCat, status: 'unchanged', oldValue: oldCat }
      } else {
        updates.push({
          baris,
          riwayat_id: matched.riwayat_id,
          nis: matched.nis,
          nama: matched.nama,
          kategori: 'catatan',
          key: 'catatan_wali_kelas',
          kolom: 'Catatan Wali Kelas',
          nilaiLama: oldCat,
          nilaiBaru: newCat,
        })
        previewRow.catatan = { value: newCat, status: 'update', oldValue: oldCat }
      }
    }

    previewRows.push(previewRow)
  })

  return {
    totalRows: rows.length,
    matchedSantriCount,
    inserts,
    updates,
    unchangedCount,
    skippedEmptyCount,
    warnings,
    errors,
    previewRows,
    hasAkademikCols: presentKitabCols.length > 0,
    hasKepribadianCols: presentKepribadianFields.length > 0,
    hasCatatanCol,
  }
}
