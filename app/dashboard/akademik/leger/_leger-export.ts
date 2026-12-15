'use client'

import type { WorkBook, WorkSheet, WritingOptions } from 'xlsx-js-style'
import { KEPRIBADIAN_FIELDS, KEPRIBADIAN_PREDIKAT } from '@/lib/akademik/kepribadian'
import type { LegerKelasMeta, LegerKitabCol, LegerSiswaRow } from '@/lib/akademik/leger-utils'

type CellStyle = Record<string, unknown>

type XlsxApi = {
  write: (data: WorkBook, opts: WritingOptions & { cellStyles?: boolean }) => BlobPart
  utils: {
    book_new: () => WorkBook
    book_append_sheet: (workbook: WorkBook, worksheet: WorkSheet, name?: string) => void
    aoa_to_sheet: (data: (string | number)[][]) => WorkSheet
  }
}

export type LegerExportInput = {
  kelasMeta: LegerKelasMeta
  semester: number
  kitab: LegerKitabCol[]
  siswa: LegerSiswaRow[]
  exportedAt?: Date
}

export type TemplateExportRow = {
  nis: string
  nama: string
  nilai: Record<string, number | null>
  kepribadian: Record<string, string>
  catatan_wali_kelas: string
}

export type TemplateExportInput = {
  kelasMeta: LegerKelasMeta
  semester: number
  kitab: LegerKitabCol[]
  rows: TemplateExportRow[]
  exportedAt?: Date
}

const THIN_BORDER = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
}

const HEADER_BORDER = {
  top: { style: 'thin', color: { rgb: '0F172A' } },
  bottom: { style: 'medium', color: { rgb: '0F172A' } },
  left: { style: 'thin', color: { rgb: '334155' } },
  right: { style: 'thin', color: { rgb: '334155' } },
}

const SUMMARY_BORDER_TOP = {
  top: { style: 'medium', color: { rgb: '334155' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
}

const SUMMARY_BORDER_MID = THIN_BORDER

const SUMMARY_BORDER_BOTTOM = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'double', color: { rgb: '0F172A' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
}

function columnName(index: number): string {
  let result = ''
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) {
    result = String.fromCharCode(65 + ((value - 1) % 26)) + result
  }
  return result
}

function cellAddress(row: number, column: number): string {
  return `${columnName(column)}${row}`
}

function sanitizeSheetName(raw: string, fallback = 'Leger'): string {
  const cleaned = String(raw || '')
    .replace(/[\\/?*\[\]:\u0000-\u001f]/g, ' ')
    .trim()
    .replace(/^'+|'+$/g, '')
    .replace(/'/g, '’')
    .trim()
    .slice(0, 31)
  return cleaned || fallback
}

function safeFilename(value: string): string {
  return (
    String(value || 'dokumen')
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 160) || 'dokumen'
  )
}

function formatWibDateTime(date: Date): string {
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Jakarta',
  })
}

function formatWibDateOnly(date: Date): string {
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  })
}

function downloadWorkbookBlob(XLSX: XlsxApi, workbook: WorkBook, filename: string) {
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

export function buildLegerWorkbook(XLSX: XlsxApi, input: LegerExportInput): WorkBook {
  const { kelasMeta, semester, kitab, siswa } = input
  const now = input.exportedAt ?? new Date()
  const semesterLabel = semester === 1 ? 'Ganjil' : 'Genap'
  const ws: WorkSheet = {}
  const merges: { s: { r: number; c: number }; e: { r: number; c: number } }[] = []
  const rowHeights: Record<number, { hpt: number }> = {}

  let maxRow = 1
  let maxCol = 0

  const setCell = (
    row: number,
    col: number,
    val: string | number,
    style: CellStyle,
    opts: { forceString?: boolean; formula?: string; numFmt?: string } = {}
  ) => {
    const isNumber = !opts.forceString && typeof val === 'number' && Number.isFinite(val)
    const fmt = opts.numFmt ?? (typeof style.numFmt === 'string' ? style.numFmt : undefined)
    ws[cellAddress(row, col)] = {
      t: isNumber ? 'n' : 's',
      v: isNumber ? val : String(val ?? ''),
      ...(opts.formula ? { f: opts.formula } : {}),
      ...(fmt ? { z: fmt } : {}),
      s: fmt ? { ...style, numFmt: fmt } : style,
    }
    maxRow = Math.max(maxRow, row)
    maxCol = Math.max(maxCol, col)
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

  const kitabCount = kitab.length
  const firstKitabCol = 3
  const lastKitabCol = firstKitabCol + kitabCount - 1
  const colJumlah = firstKitabCol + kitabCount
  const colRata = colJumlah + 1
  const colRank = colJumlah + 2
  const colPredikat = colJumlah + 3
  const lastCol = colPredikat

  // ── KOP DOKUMEN ──
  setCell(1, 0, 'LEMBAGA PENDIDIKAN PONDOK PESANTREN SUKAHIDENG', {
    font: { name: 'Arial', sz: 12, bold: true, color: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  })
  mergeRow(1, 0, lastCol)
  rowHeights[0] = { hpt: 20 }

  setCell(2, 0, 'LEGER NILAI RAPOR SANTRI', {
    font: { name: 'Arial', sz: 14, bold: true, color: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  })
  mergeRow(2, 0, lastCol)
  rowHeights[1] = { hpt: 24 }

  const waliLabel = kelasMeta.wali_kelas_nama?.trim() || '-'
  setCell(
    3,
    0,
    `Kelas: ${kelasMeta.nama_kelas}   |   Marhalah: ${kelasMeta.marhalah_nama}   |   Semester: ${semesterLabel}   |   Tahun Ajaran: ${kelasMeta.tahun_ajaran_nama}   |   Wali Kelas: ${waliLabel}`,
    {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '334155' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: { bottom: { style: 'medium', color: { rgb: '0F172A' } } },
    }
  )
  mergeRow(3, 0, lastCol, {
    border: { bottom: { style: 'medium', color: { rgb: '0F172A' } } },
  })
  rowHeights[2] = { hpt: 20 }

  setCell(
    4,
    0,
    `Dicetak: ${formatWibDateTime(now)} WIB   |   Jumlah Santri: ${siswa.length}   |   Jumlah Kitab (Pembagi Rata-rata): ${kitabCount}`,
    {
      font: { name: 'Arial', sz: 9, italic: true, color: { rgb: '64748B' } },
      alignment: { horizontal: 'center', vertical: 'center' },
    }
  )
  mergeRow(4, 0, lastCol)
  rowHeights[3] = { hpt: 16 }
  rowHeights[4] = { hpt: 8 }

  // ── HEADER TABEL (Row 6) ──
  const headerRow = 6
  rowHeights[headerRow - 1] = { hpt: 32 }

  const makeHeaderStyle = (bgRgb: string): CellStyle => ({
    font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
    fill: { patternType: 'solid', fgColor: { rgb: bgRgb } },
    border: HEADER_BORDER,
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  })

  const thDark = makeHeaderStyle('1E293B')
  setCell(headerRow, 0, 'NO', thDark)
  setCell(headerRow, 1, 'NIS', thDark)
  setCell(headerRow, 2, 'NAMA SANTRI', thDark)
  kitab.forEach((k, idx) => setCell(headerRow, firstKitabCol + idx, k.nama, thDark))
  setCell(headerRow, colJumlah, 'JUMLAH', makeHeaderStyle('9A3412'))
  setCell(headerRow, colRata, 'RATA-RATA', makeHeaderStyle('1D4ED8'))
  setCell(headerRow, colRank, 'RANK', makeHeaderStyle('15803D'))
  setCell(headerRow, colPredikat, 'PREDIKAT', makeHeaderStyle('3730A3'))

  // ── BARIS DATA SANTRI ──
  const firstDataRow = headerRow + 1
  siswa.forEach((s, idx) => {
    const rowNum = firstDataRow + idx
    rowHeights[rowNum - 1] = { hpt: 20 }

    const rankNum = typeof s.rank === 'number' ? s.rank : Number(s.rank)
    const isTop3 = Number.isInteger(rankNum) && rankNum >= 1 && rankNum <= 3
    const rowBg = isTop3 ? 'FEFCE8' : idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF'

    const baseFill = { patternType: 'solid', fgColor: { rgb: rowBg } }
    const cellCenter: CellStyle = {
      font: { name: 'Arial', sz: 10, color: { rgb: '0F172A' } },
      fill: baseFill,
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
    }
    const cellName: CellStyle = {
      font: { name: 'Arial', sz: 10, bold: isTop3, color: { rgb: '0F172A' } },
      fill: baseFill,
      border: THIN_BORDER,
      alignment: { horizontal: 'left', vertical: 'center' },
    }
    const cellScore: CellStyle = {
      font: { name: 'Arial', sz: 10, color: { rgb: '0F172A' } },
      fill: baseFill,
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
      numFmt: '0',
    }
    const cellEmptyScore: CellStyle = {
      font: { name: 'Arial', sz: 10, color: { rgb: '94A3B8' } },
      fill: baseFill,
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
    }
    const cellJumlah: CellStyle = {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '9A3412' } },
      fill: { patternType: 'solid', fgColor: { rgb: isTop3 ? 'FEF3C7' : 'FFF7ED' } },
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
      numFmt: '0',
    }
    const cellRata: CellStyle = {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '1D4ED8' } },
      fill: { patternType: 'solid', fgColor: { rgb: isTop3 ? 'DBEAFE' : 'EFF6FF' } },
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
      numFmt: '0.00',
    }
    const cellRank: CellStyle = {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: isTop3 ? '15803D' : '334155' } },
      fill: { patternType: 'solid', fgColor: { rgb: isTop3 ? 'DCFCE7' : 'F0FDF4' } },
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
    }
    const cellPredikat: CellStyle = {
      font: { name: 'Arial', sz: 10, bold: isTop3, color: { rgb: '3730A3' } },
      fill: baseFill,
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
    }

    setCell(rowNum, 0, idx + 1, cellCenter)
    setCell(rowNum, 1, s.nis || '-', cellCenter, { forceString: true, numFmt: '@' })
    setCell(rowNum, 2, s.nama || '-', cellName, { forceString: true })

    kitab.forEach((k, kIdx) => {
      const val = s.nilai?.[k.id]
      if (typeof val === 'number' && Number.isFinite(val)) {
        setCell(rowNum, firstKitabCol + kIdx, val, cellScore)
      } else {
        setCell(rowNum, firstKitabCol + kIdx, '-', cellEmptyScore, { forceString: true })
      }
    })

    const jumlahFormula =
      kitabCount > 0
        ? `SUM(${cellAddress(rowNum, firstKitabCol)}:${cellAddress(rowNum, lastKitabCol)})`
        : undefined
    const rataFormula =
      kitabCount > 0
        ? `ROUND(${cellAddress(rowNum, colJumlah)}/${kitabCount},2)`
        : undefined

    setCell(rowNum, colJumlah, s.jumlah, cellJumlah, { formula: jumlahFormula, numFmt: '0' })
    setCell(rowNum, colRata, s.rata, cellRata, { formula: rataFormula, numFmt: '0.00' })
    if (typeof s.rank === 'number') {
      setCell(rowNum, colRank, s.rank, cellRank)
    } else {
      setCell(rowNum, colRank, s.rank || '-', cellRank, { forceString: true })
    }
    setCell(rowNum, colPredikat, s.predikat || '-', cellPredikat, { forceString: true })
  })

  // ── BARIS STATISTIK KELAS ──
  const lastDataRow = firstDataRow + Math.max(0, siswa.length - 1)
  if (siswa.length > 0) {
    const summaryDefs: {
      label: string
      border: typeof THIN_BORDER
      bg: string
      calc: (vals: number[]) => number
      fnName: 'AVERAGE' | 'MAX' | 'MIN'
    }[] = [
      {
        label: 'RATA-RATA KELAS',
        border: SUMMARY_BORDER_TOP,
        bg: 'F1F5F9',
        calc: vals => Number((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)),
        fnName: 'AVERAGE',
      },
      {
        label: 'NILAI TERTINGGI',
        border: SUMMARY_BORDER_MID,
        bg: 'F8FAFC',
        calc: vals => Math.max(...vals),
        fnName: 'MAX',
      },
      {
        label: 'NILAI TERENDAH',
        border: SUMMARY_BORDER_BOTTOM,
        bg: 'F1F5F9',
        calc: vals => Math.min(...vals),
        fnName: 'MIN',
      },
    ]

    summaryDefs.forEach((def, sIdx) => {
      const rowNum = lastDataRow + 1 + sIdx
      rowHeights[rowNum - 1] = { hpt: 20 }

      const labelStyle: CellStyle = {
        font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '0F172A' } },
        fill: { patternType: 'solid', fgColor: { rgb: def.bg } },
        border: def.border,
        alignment: { horizontal: 'center', vertical: 'center' },
      }
      const valStyle = (numFmt: string): CellStyle => ({
        font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '0F172A' } },
        fill: { patternType: 'solid', fgColor: { rgb: def.bg } },
        border: def.border,
        alignment: { horizontal: 'center', vertical: 'center' },
        numFmt,
      })

      setCell(rowNum, 0, def.label, labelStyle, { forceString: true })
      mergeRow(rowNum, 0, 2, labelStyle)

      kitab.forEach((k, kIdx) => {
        const colIdx = firstKitabCol + kIdx
        const vals = siswa
          .map(s => s.nilai?.[k.id])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))

        if (vals.length > 0) {
          const colLetter = columnName(colIdx)
          const range = `${colLetter}${firstDataRow}:${colLetter}${lastDataRow}`
          const formula =
            def.fnName === 'AVERAGE'
              ? `ROUND(AVERAGE(${range}),2)`
              : `${def.fnName}(${range})`
          setCell(
            rowNum,
            colIdx,
            def.calc(vals),
            valStyle(def.fnName === 'AVERAGE' ? '0.00' : '0'),
            { formula }
          )
        } else {
          setCell(rowNum, colIdx, '-', valStyle('@'), { forceString: true })
        }
      })

      const jmlVals = siswa.map(s => Number(s.jumlah) || 0)
      const rataVals = siswa.map(s => Number(s.rata) || 0)
      const jmlRange = `${columnName(colJumlah)}${firstDataRow}:${columnName(colJumlah)}${lastDataRow}`
      const rataRange = `${columnName(colRata)}${firstDataRow}:${columnName(colRata)}${lastDataRow}`

      setCell(
        rowNum,
        colJumlah,
        def.calc(jmlVals),
        valStyle(def.fnName === 'AVERAGE' ? '0.00' : '0'),
        {
          formula:
            def.fnName === 'AVERAGE'
              ? `ROUND(AVERAGE(${jmlRange}),2)`
              : `${def.fnName}(${jmlRange})`,
        }
      )
      setCell(rowNum, colRata, def.calc(rataVals), valStyle('0.00'), {
        formula:
          def.fnName === 'AVERAGE'
            ? `ROUND(AVERAGE(${rataRange}),2)`
            : `ROUND(${def.fnName}(${rataRange}),2)`,
      })
      setCell(rowNum, colRank, '', labelStyle, { forceString: true })
      setCell(rowNum, colPredikat, '', labelStyle, { forceString: true })
    })
  }

  // ── BLOK TANDA TANGAN ──
  const sigStartCol = Math.max(2, lastCol - 2)
  const sigBaseRow = (siswa.length > 0 ? lastDataRow + 3 : headerRow) + 2
  const sigStyle: CellStyle = {
    font: { name: 'Arial', sz: 10, color: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  }
  const sigBoldStyle: CellStyle = {
    font: { name: 'Arial', sz: 10, bold: true, underline: true, color: { rgb: '0F172A' } },
    alignment: { horizontal: 'center', vertical: 'center' },
  }
  setCell(sigBaseRow, sigStartCol, `Sukahideng, ${formatWibDateOnly(now)}`, sigStyle, { forceString: true })
  mergeRow(sigBaseRow, sigStartCol, lastCol)
  setCell(sigBaseRow + 1, sigStartCol, 'Wali Kelas,', sigStyle, { forceString: true })
  mergeRow(sigBaseRow + 1, sigStartCol, lastCol)
  rowHeights[sigBaseRow + 1] = { hpt: 18 }
  rowHeights[sigBaseRow + 2] = { hpt: 18 }
  rowHeights[sigBaseRow + 3] = { hpt: 18 }
  setCell(
    sigBaseRow + 5,
    sigStartCol,
    waliLabel !== '-' ? waliLabel : '........................................',
    sigBoldStyle,
    { forceString: true }
  )
  mergeRow(sigBaseRow + 5, sigStartCol, lastCol)

  // ── METADATA SHEET ──
  ws['!ref'] = `A1:${cellAddress(maxRow, maxCol)}`
  ws['!merges'] = merges

  const cols: { wch: number }[] = [
    { wch: 5 },
    { wch: 13 },
    { wch: Math.min(34, Math.max(22, ...siswa.map(s => (s.nama || '').length + 3))) },
    ...kitab.map(k => ({ wch: Math.min(18, Math.max(9, k.nama.length + 2)) })),
    { wch: 10 },
    { wch: 11 },
    { wch: 8 },
    { wch: 14 },
  ]
  ws['!cols'] = cols
  ws['!rows'] = Array.from({ length: maxRow }, (_, i) => rowHeights[i] ?? { hpt: 19 })
  ws['!pageSetup'] = { paperSize: 9, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 }

  const workbook = XLSX.utils.book_new()
  const sheetName = sanitizeSheetName(`Leger ${kelasMeta.nama_kelas}`)
  XLSX.utils.book_append_sheet(workbook, ws, sheetName)
  return workbook
}

export async function exportLegerExcel(input: LegerExportInput) {
  const XLSXModule = await import('xlsx-js-style')
  const XLSX = (XLSXModule.default ?? XLSXModule) as unknown as XlsxApi
  const workbook = buildLegerWorkbook(XLSX, input)
  const smt = input.semester === 1 ? 'Ganjil' : 'Genap'
  const ta = input.kelasMeta.tahun_ajaran_nama.replace(/\//g, '-')
  const filename = safeFilename(`Leger_Nilai_Rapor_${input.kelasMeta.nama_kelas}_Smt_${smt}_${ta}`) + '.xlsx'
  downloadWorkbookBlob(XLSX, workbook, filename)
}

export function buildTemplateNilaiWorkbook(XLSX: XlsxApi, input: TemplateExportInput): WorkBook {
  const { kelasMeta, semester, kitab, rows } = input
  const now = input.exportedAt ?? new Date()
  const ws: WorkSheet = {}
  const rowHeights: Record<number, { hpt: number }> = {}
  let maxRow = 1
  let maxCol = 0

  const setCell = (
    row: number,
    col: number,
    val: string | number,
    style: CellStyle,
    opts: { forceString?: boolean; numFmt?: string } = {}
  ) => {
    const isNumber = !opts.forceString && typeof val === 'number' && Number.isFinite(val)
    const fmt = opts.numFmt ?? (typeof style.numFmt === 'string' ? style.numFmt : undefined)
    ws[cellAddress(row, col)] = {
      t: isNumber ? 'n' : 's',
      v: isNumber ? val : String(val ?? ''),
      ...(fmt ? { z: fmt } : {}),
      s: fmt ? { ...style, numFmt: fmt } : style,
    }
    maxRow = Math.max(maxRow, row)
    maxCol = Math.max(maxCol, col)
  }

  const headers: { label: string; group: 'id' | 'kitab' | 'akhlak' | 'catatan'; wch: number }[] = [
    { label: 'NIS', group: 'id', wch: 14 },
    { label: 'NAMA SANTRI', group: 'id', wch: Math.min(34, Math.max(24, ...rows.map(r => r.nama.length + 3))) },
    ...kitab.map(k => ({
      label: k.nama.toUpperCase(),
      group: 'kitab' as const,
      wch: Math.min(20, Math.max(11, k.nama.length + 3)),
    })),
    ...KEPRIBADIAN_FIELDS.map(f => ({
      label: f.label.toUpperCase(),
      group: 'akhlak' as const,
      wch: Math.max(16, f.label.length + 2),
    })),
    { label: 'CATATAN WALI KELAS', group: 'catatan', wch: 36 },
  ]

  const headerBg: Record<'id' | 'kitab' | 'akhlak' | 'catatan', string> = {
    id: '1E293B',
    kitab: '1E3A8A',
    akhlak: '065F46',
    catatan: '3730A3',
  }

  rowHeights[0] = { hpt: 28 }
  headers.forEach((h, cIdx) => {
    setCell(1, cIdx, h.label, {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: headerBg[h.group] } },
      border: HEADER_BORDER,
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    })
  })

  rows.forEach((row, idx) => {
    const rNum = idx + 2
    rowHeights[rNum - 1] = { hpt: 20 }
    const zebra = idx % 2 === 1 ? 'F8FAFC' : 'FFFFFF'
    const fill = { patternType: 'solid', fgColor: { rgb: zebra } }

    const centerStyle: CellStyle = {
      font: { name: 'Arial', sz: 10, color: { rgb: '0F172A' } },
      fill,
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
    }
    const nameStyle: CellStyle = {
      font: { name: 'Arial', sz: 10, bold: true, color: { rgb: '0F172A' } },
      fill,
      border: THIN_BORDER,
      alignment: { horizontal: 'left', vertical: 'center' },
    }
    const scoreStyle: CellStyle = {
      font: { name: 'Arial', sz: 10, color: { rgb: '1E3A8A' } },
      fill,
      border: THIN_BORDER,
      alignment: { horizontal: 'center', vertical: 'center' },
      numFmt: '0',
    }
    const catatanStyle: CellStyle = {
      font: { name: 'Arial', sz: 10, color: { rgb: '0F172A' } },
      fill,
      border: THIN_BORDER,
      alignment: { horizontal: 'left', vertical: 'center', wrapText: true },
    }

    let col = 0
    setCell(rNum, col++, row.nis || '', centerStyle, { forceString: true, numFmt: '@' })
    setCell(rNum, col++, row.nama || '', nameStyle, { forceString: true })

    for (const k of kitab) {
      const val = row.nilai?.[k.id]
      if (typeof val === 'number' && Number.isFinite(val)) {
        setCell(rNum, col++, val, scoreStyle)
      } else {
        setCell(rNum, col++, '', scoreStyle, { forceString: true })
      }
    }

    for (const f of KEPRIBADIAN_FIELDS) {
      const code = String(row.kepribadian?.[f.key] ?? '').trim()
      setCell(rNum, col++, code, centerStyle, { forceString: true })
    }

    setCell(rNum, col++, row.catatan_wali_kelas || '', catatanStyle, { forceString: true })
  })

  ws['!ref'] = `A1:${cellAddress(maxRow, maxCol)}`
  ws['!cols'] = headers.map(h => ({ wch: h.wch }))
  ws['!rows'] = Array.from({ length: maxRow }, (_, i) => rowHeights[i] ?? { hpt: 20 })
  ws['!pageSetup'] = { paperSize: 9, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 }

  // ── SHEET 2: PANDUAN PENGISIAN ──
  const guideRows = [
    ['PANDUAN PENGISIAN TEMPLATE NILAI RAPOR'],
    ['Kelas', kelasMeta.nama_kelas],
    ['Marhalah', kelasMeta.marhalah_nama],
    ['Semester', semester === 1 ? 'Ganjil (1)' : 'Genap (2)'],
    ['Tahun Ajaran', kelasMeta.tahun_ajaran_nama],
    ['Waktu Unduh', `${formatWibDateTime(now)} WIB`],
    ['Jumlah Santri', rows.length],
    ['Jumlah Kitab Ter-assign', kitab.length],
    [],
    ['ATURAN IMPORT (UPSERT)'],
    ['1. Jangan ubah nama header kolom pada baris 1 sheet "Template Nilai" maupun kolom NIS.'],
    ['2. Nilai yang sudah tersimpan di sistem otomatis ikut terisi pada template ini.'],
    ['3. Isi nilai kitab berupa bilangan bulat 0 sampai 100.'],
    ['4. Sel yang dibiarkan KOSONG tidak akan menghapus nilai yang sudah tersimpan di database.'],
    ['5. Jika ada nilai yang diubah dari nilai sebelumnya, sistem akan meminta konfirmasi sebelum menyimpan.'],
    [],
    ['KODE PREDIKAT KEPRIBADIAN'],
    ...KEPRIBADIAN_PREDIKAT.map(p => [p.code, `${p.description} (setara skor ${p.score})`]),
  ]
  const guideWs = XLSX.utils.aoa_to_sheet(guideRows)
  guideWs['!cols'] = [{ wch: 28 }, { wch: 64 }]

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, ws, 'Template Nilai')
  XLSX.utils.book_append_sheet(workbook, guideWs, 'Panduan Pengisian')
  return workbook
}

export async function exportTemplateNilaiExcel(input: TemplateExportInput) {
  const XLSXModule = await import('xlsx-js-style')
  const XLSX = (XLSXModule.default ?? XLSXModule) as unknown as XlsxApi
  const workbook = buildTemplateNilaiWorkbook(XLSX, input)
  const smt = input.semester === 1 ? 'Ganjil' : 'Genap'
  const ta = input.kelasMeta.tahun_ajaran_nama.replace(/\//g, '-')
  const filename = safeFilename(`Template_Nilai_Rapor_${input.kelasMeta.nama_kelas}_Smt_${smt}_${ta}`) + '.xlsx'
  downloadWorkbookBlob(XLSX, workbook, filename)
}
