'use client'

import type { WorkBook, WorkSheet, WritingOptions } from 'xlsx-js-style'
import { formatAsramaKamar, type KejuaraanRow } from '@/lib/akademik/ranking-utils'

type CellStyle = Record<string, unknown>

export type XlsxRankingApi = {
  write: (data: WorkBook, opts: WritingOptions & { cellStyles?: boolean }) => BlobPart
  utils: {
    book_new: () => WorkBook
    book_append_sheet: (workbook: WorkBook, worksheet: WorkSheet, name?: string) => void
  }
}

export type KejuaraanExportInput = {
  semester: number
  tahunAjaranNama: string
  rows: KejuaraanRow[]
  orientation?: 'landscape' | 'portrait'
  exportedAt?: Date
}

const THIN_BORDER = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
}

const DARK_BORDER = {
  top: { style: 'thin', color: { rgb: '334155' } },
  bottom: { style: 'thin', color: { rgb: '334155' } },
  left: { style: 'thin', color: { rgb: '334155' } },
  right: { style: 'thin', color: { rgb: '334155' } },
}

function colLetter(colIdx: number): string {
  let n = colIdx + 1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

function cellAddress(row1Based: number, col0Based: number): string {
  return `${colLetter(col0Based)}${row1Based}`
}

function safeFilename(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
}

function formatWibDateOnly(date: Date): string {
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  })
}

function downloadWorkbookBlob(XLSX: XlsxRankingApi, workbook: WorkBook, filename: string) {
  const wbout = XLSX.write(workbook, {
    bookType: 'xlsx',
    type: 'array',
    cellStyles: true,
  })
  const blob = new Blob([wbout], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * Workbook 3 sheet (`Juara 1`, `Juara 2`, `Juara 3`) dengan baris 1 sebagai
 * header datar agar kompatibel langsung dengan Word Mail Merge piagam &
 * dapat di-import kembali secara akurat (termasuk kolom `NIS`).
 */
export function buildMailMergeKejuaraanWorkbook(
  XLSX: XlsxRankingApi,
  input: KejuaraanExportInput
): WorkBook {
  const workbook = XLSX.utils.book_new()
  const headers = ['Kelas', 'Ranking', 'Nama Santri', 'Nomor', 'NIS']
  let counter = 0

  for (const rank of [1, 2, 3] as const) {
    const ws: WorkSheet = {}
    const rowHeights: Record<number, { hpt: number }> = { 0: { hpt: 24 } }
    const filtered = input.rows.filter(r => r.rank === rank && r.santri_nama.trim().length > 0)

    const setCell = (
      row1Based: number,
      col0Based: number,
      val: string | number,
      style: CellStyle,
      opts: { forceString?: boolean; numFmt?: string } = {}
    ) => {
      const isNumber = !opts.forceString && typeof val === 'number' && Number.isFinite(val)
      const fmt = opts.numFmt ?? (typeof style.numFmt === 'string' ? style.numFmt : undefined)
      ws[cellAddress(row1Based, col0Based)] = {
        t: isNumber ? 'n' : 's',
        v: isNumber ? val : String(val ?? ''),
        ...(fmt ? { z: fmt } : {}),
        s: fmt ? { ...style, numFmt: fmt } : style,
      }
    }

    const headerStyle: CellStyle = {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: '1E293B' } },
      border: DARK_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
    }
    headers.forEach((h, c) => setCell(1, c, h, headerStyle, { forceString: true }))

    let maxKelasLen = 10
    let maxNamaLen = 18
    let maxNisLen = 12

    filtered.forEach((row, idx) => {
      counter += 1
      const rNum = idx + 2
      rowHeights[rNum - 1] = { hpt: 20 }
      const fill =
        idx % 2 === 1
          ? { patternType: 'solid', fgColor: { rgb: 'F8FAFC' } }
          : { patternType: 'solid', fgColor: { rgb: 'FFFFFF' } }

      const baseCenter: CellStyle = {
        font: { name: 'Arial', sz: 10, color: { rgb: '0F172A' } },
        fill,
        border: THIN_BORDER,
        alignment: { horizontal: 'center', vertical: 'center' },
      }
      const leftStyle: CellStyle = {
        ...baseCenter,
        alignment: { horizontal: 'left', vertical: 'center' },
      }
      const namaStyle: CellStyle = {
        ...leftStyle,
        font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '0F172A' } },
      }

      const nomor = String(counter).padStart(3, '0')
      const kelasLabel = row.kelas_nama || '-'
      const namaLabel = row.santri_nama.trim()
      const nisLabel = row.nis || ''

      maxKelasLen = Math.max(maxKelasLen, kelasLabel.length + 2)
      maxNamaLen = Math.max(maxNamaLen, namaLabel.length + 3)
      maxNisLen = Math.max(maxNisLen, nisLabel.length + 2)

      setCell(rNum, 0, kelasLabel, leftStyle, { forceString: true })
      setCell(rNum, 1, rank, baseCenter)
      setCell(rNum, 2, namaLabel, namaStyle, { forceString: true })
      setCell(rNum, 3, nomor, baseCenter, { forceString: true, numFmt: '@' })
      setCell(rNum, 4, nisLabel, baseCenter, { forceString: true, numFmt: '@' })
    })

    const maxRow = Math.max(1, filtered.length + 1)
    ws['!ref'] = `A1:E${maxRow}`
    ws['!cols'] = [
      { wch: Math.min(28, maxKelasLen) },
      { wch: 10 },
      { wch: Math.min(40, maxNamaLen) },
      { wch: 10 },
      { wch: Math.min(18, maxNisLen) },
    ]
    ws['!rows'] = Array.from({ length: maxRow }, (_, i) => rowHeights[i] ?? { hpt: 20 })
    XLSX.utils.book_append_sheet(workbook, ws, `Juara ${rank}`)
  }

  return workbook
}

export async function exportMailMergeKejuaraanExcel(input: KejuaraanExportInput) {
  const XLSXModule = await import('xlsx-js-style')
  const XLSX = (XLSXModule.default ?? XLSXModule) as unknown as XlsxRankingApi
  const workbook = buildMailMergeKejuaraanWorkbook(XLSX, input)
  const sem = Number(input.semester) === 2 ? 'Genap' : 'Ganjil'
  const ta = input.tahunAjaranNama.replace(/\//g, '-')
  const filename = safeFilename(`MailMerge_Piagam_Kejuaraan_Smt_${sem}_${ta}`) + '.xlsx'
  downloadWorkbookBlob(XLSX, workbook, filename)
}

/**
 * Workbook 1 sheet (`Lampiran SK`) terformat rapi untuk kebutuhan pembacaan
 * daftar pemenang saat acara & arsip SK Kejuaraan EHB.
 */
export function buildLampiranSkWorkbook(
  XLSX: XlsxRankingApi,
  input: KejuaraanExportInput
): WorkBook {
  const semLabel = Number(input.semester) === 2 ? 'GENAP' : 'GANJIL'
  const now = input.exportedAt ?? new Date()
  const ws: WorkSheet = {}
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = []
  const rowHeights: Record<number, { hpt: number }> = {}
  let maxRow = 1
  const lastCol = 7

  const setCell = (
    row1Based: number,
    col0Based: number,
    val: string | number,
    style: CellStyle,
    opts: { forceString?: boolean; numFmt?: string } = {}
  ) => {
    const isNumber = !opts.forceString && typeof val === 'number' && Number.isFinite(val)
    const fmt = opts.numFmt ?? (typeof style.numFmt === 'string' ? style.numFmt : undefined)
    ws[cellAddress(row1Based, col0Based)] = {
      t: isNumber ? 'n' : 's',
      v: isNumber ? val : String(val ?? ''),
      ...(fmt ? { z: fmt } : {}),
      s: fmt ? { ...style, numFmt: fmt } : style,
    }
    maxRow = Math.max(maxRow, row1Based)
  }

  const mergeRow = (row1Based: number, startCol: number, endCol: number, style?: CellStyle) => {
    if (style) {
      for (let c = startCol; c <= endCol; c++) {
        if (!ws[cellAddress(row1Based, c)]) {
          setCell(row1Based, c, '', style, { forceString: true })
        } else {
          const existing = ws[cellAddress(row1Based, c)] as { s?: CellStyle }
          existing.s = { ...(existing.s || {}), ...style }
        }
      }
    }
    if (endCol > startCol) {
      merges.push({
        s: { r: row1Based - 1, c: startCol },
        e: { r: row1Based - 1, c: endCol },
      })
    }
  }

  // ── KOP & JUDUL ──
  setCell(1, 0, 'LEMBAGA PENDIDIKAN PONDOK PESANTREN SUKAHIDENG', {
    font: { name: 'Arial', sz: 12, bold: true, color: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  })
  mergeRow(1, 0, lastCol)
  rowHeights[0] = { hpt: 20 }

  setCell(2, 0, 'LAMPIRAN KEPUTUSAN KEJUARAAN EHB', {
    font: { name: 'Arial', sz: 14, bold: true, color: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  })
  mergeRow(2, 0, lastCol)
  rowHeights[1] = { hpt: 24 }

  setCell(
    3,
    0,
    `SEMESTER ${semLabel}   ·   TAHUN AJARAN ${input.tahunAjaranNama}`,
    {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '334155' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    }
  )
  mergeRow(3, 0, lastCol)
  rowHeights[2] = { hpt: 18 }
  rowHeights[3] = { hpt: 8 }

  // ── HEADER TABEL (Baris 5) ──
  const headerRow = 5
  const headers = [
    'No',
    'Tingkat / Kelas',
    'Wali Kelas',
    'Juara',
    'Nama Santri',
    'Asrama / Kamar',
    'Jml Nilai',
    'Rata-rata',
  ]
  const headerStyle: CellStyle = {
    font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: '1E293B' } },
    border: DARK_BORDER,
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  }
  headers.forEach((h, c) => setCell(headerRow, c, h, headerStyle, { forceString: true }))
  rowHeights[headerRow - 1] = { hpt: 26 }

  // Kelompokkan per kelas_id
  const groups: { kelas_id: string; kelas_nama: string; wali_kelas: string; items: KejuaraanRow[] }[] = []
  const byId = new Map<string, number>()
  for (const r of input.rows) {
    let idx = byId.get(r.kelas_id)
    if (idx === undefined) {
      idx = groups.length
      byId.set(r.kelas_id, idx)
      groups.push({
        kelas_id: r.kelas_id,
        kelas_nama: r.kelas_nama,
        wali_kelas: r.wali_kelas || '-',
        items: [],
      })
    }
    groups[idx].items.push(r)
  }

  let curRow = headerRow + 1
  let maxKelasLen = 18
  let maxWaliLen = 18
  let maxNamaLen = 24
  let maxAsramaLen = 16

  groups.forEach((group, gIdx) => {
    const startRow = curRow
    const endRow = curRow + group.items.length - 1
    maxKelasLen = Math.max(maxKelasLen, group.kelas_nama.length + 3)
    maxWaliLen = Math.max(maxWaliLen, group.wali_kelas.length + 3)

    const classBg = gIdx % 2 === 1 ? 'F8FAFC' : 'FFFFFF'

    group.items.forEach((item, itemIdx) => {
      const rNum = curRow++
      rowHeights[rNum - 1] = { hpt: 20 }
      const isLastInClass = itemIdx === group.items.length - 1
      const cellBorder = {
        top: { style: 'thin', color: { rgb: 'CBD5E1' } },
        bottom: { style: isLastInClass ? 'medium' : 'thin', color: { rgb: isLastInClass ? '64748B' : 'CBD5E1' } },
        left: { style: 'thin', color: { rgb: 'CBD5E1' } },
        right: { style: 'thin', color: { rgb: 'CBD5E1' } },
      }

      const rankFillColor =
        item.rank === 1 ? 'FEF3C7' : item.rank === 2 ? 'F1F5F9' : 'FFEDD5'
      const rankFontColor =
        item.rank === 1 ? '92400E' : item.rank === 2 ? '334155' : '9A3412'

      const baseStyle: CellStyle = {
        font: { name: 'Arial', sz: 10, color: { rgb: '0F172A' } },
        fill: { patternType: 'solid', fgColor: { rgb: classBg } },
        border: cellBorder,
        alignment: { horizontal: 'center', vertical: 'center' },
      }

      const rankStyle: CellStyle = {
        font: { name: 'Arial', sz: 10, bold: true, color: { rgb: rankFontColor } },
        fill: { patternType: 'solid', fgColor: { rgb: rankFillColor } },
        border: cellBorder,
        alignment: { horizontal: 'center', vertical: 'center' },
      }

      const hasSantri = Boolean(item.santri_nama.trim())
      const namaStyle: CellStyle = {
        font: {
          name: 'Arial',
          sz: 10,
          bold: hasSantri,
          italic: !hasSantri,
          color: { rgb: hasSantri ? '0F172A' : '94A3B8' },
        },
        fill: { patternType: 'solid', fgColor: { rgb: classBg } },
        border: cellBorder,
        alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
      }

      const asramaText = formatAsramaKamar(item.asrama, item.kamar)
      if (item.santri_nama.trim()) {
        maxNamaLen = Math.max(maxNamaLen, item.santri_nama.trim().length + 4)
      }
      if (asramaText) {
        maxAsramaLen = Math.max(maxAsramaLen, asramaText.length + 3)
      }

      if (itemIdx === 0) {
        const mergedColStyle: CellStyle = {
          font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '0F172A' } },
          fill: { patternType: 'solid', fgColor: { rgb: classBg } },
          border: cellBorder,
          alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        }
        const waliStyle: CellStyle = {
          ...mergedColStyle,
          font: { name: 'Arial', sz: 9, color: { rgb: '475569' } },
          alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
        }
        setCell(rNum, 0, gIdx + 1, mergedColStyle)
        setCell(rNum, 1, group.kelas_nama, mergedColStyle, { forceString: true })
        setCell(rNum, 2, group.wali_kelas, waliStyle, { forceString: true })
      } else {
        setCell(rNum, 0, '', baseStyle, { forceString: true })
        setCell(rNum, 1, '', baseStyle, { forceString: true })
        setCell(rNum, 2, '', baseStyle, { forceString: true })
      }

      setCell(rNum, 3, item.rank, rankStyle)
      setCell(rNum, 4, hasSantri ? item.santri_nama.trim().toUpperCase() : '-', namaStyle, {
        forceString: true,
      })
      setCell(rNum, 5, asramaText || '-', baseStyle, { forceString: true })

      if (item.jumlah !== null && Number.isFinite(item.jumlah)) {
        setCell(rNum, 6, item.jumlah, baseStyle, { numFmt: '#,##0' })
      } else {
        setCell(rNum, 6, '-', baseStyle, { forceString: true })
      }

      if (item.rata !== null && Number.isFinite(item.rata)) {
        setCell(rNum, 7, item.rata, { ...baseStyle, font: { ...baseStyle.font as object, bold: true } }, { numFmt: '0.00' })
      } else {
        setCell(rNum, 7, '-', baseStyle, { forceString: true })
      }
    })

    if (endRow > startRow) {
      for (const c of [0, 1, 2]) {
        merges.push({
          s: { r: startRow - 1, c },
          e: { r: endRow - 1, c },
        })
      }
    }
  })

  // ── BLOK TANDA TANGAN SEKPEN ──
  const sigRow = curRow + 1
  const sigStyle: CellStyle = {
    font: { name: 'Arial', sz: 10, color: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  }
  const sigBoldStyle: CellStyle = {
    font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  }
  setCell(sigRow, 5, `Sukahideng, ${formatWibDateOnly(now)}`, sigStyle, { forceString: true })
  mergeRow(sigRow, 5, lastCol)
  setCell(sigRow + 1, 5, 'Sekretaris Pendidikan,', sigStyle, { forceString: true })
  mergeRow(sigRow + 1, 5, lastCol)
  setCell(sigRow + 5, 5, '( ........................................ )', sigBoldStyle, { forceString: true })
  mergeRow(sigRow + 5, 5, lastCol)

  ws['!ref'] = `A1:${cellAddress(maxRow, lastCol)}`
  ws['!merges'] = merges
  ws['!cols'] = [
    { wch: 6 },
    { wch: Math.min(26, maxKelasLen) },
    { wch: Math.min(28, maxWaliLen) },
    { wch: 8 },
    { wch: Math.min(38, maxNamaLen) },
    { wch: Math.min(22, maxAsramaLen) },
    { wch: 11 },
    { wch: 11 },
  ]
  ws['!rows'] = Array.from({ length: maxRow }, (_, i) => rowHeights[i] ?? { hpt: 20 })
  ws['!pageSetup'] = {
    paperSize: 9,
    orientation: input.orientation ?? 'landscape',
    fitToWidth: 1,
    fitToHeight: 0,
  }

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, ws, 'Lampiran SK')
  return workbook
}

export async function exportLampiranSkExcel(input: KejuaraanExportInput) {
  const XLSXModule = await import('xlsx-js-style')
  const XLSX = (XLSXModule.default ?? XLSXModule) as unknown as XlsxRankingApi
  const workbook = buildLampiranSkWorkbook(XLSX, input)
  const sem = Number(input.semester) === 2 ? 'Genap' : 'Ganjil'
  const ta = input.tahunAjaranNama.replace(/\//g, '-')
  const filename = safeFilename(`Lampiran_SK_Kejuaraan_Smt_${sem}_${ta}`) + '.xlsx'
  downloadWorkbookBlob(XLSX, workbook, filename)
}
