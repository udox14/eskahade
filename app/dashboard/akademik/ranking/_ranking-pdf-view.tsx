'use client'

import { forwardRef } from 'react'
import {
  formatAsramaKamar,
  formatRataDisplay,
  type KejuaraanRow,
} from '@/lib/akademik/ranking-utils'

export function getLampiranSkPageStyle(orientation: 'landscape' | 'portrait'): string {
  const size = orientation === 'landscape' ? '330mm 215mm' : '215mm 330mm'
  return `
    @page {
      size: ${size};
      margin: 10mm;
    }
    @media print {
      html, body {
        margin: 0 !important;
        padding: 0 !important;
        background: #ffffff !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .sk-pdf-sheet {
        width: 100% !important;
        margin: 0 !important;
        padding: 0 !important;
        box-shadow: none !important;
      }
      .sk-pdf-table thead {
        display: table-header-group;
      }
      .sk-class-group {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .sk-pdf-signature {
        break-inside: avoid;
        page-break-inside: avoid;
      }
    }
  `
}

type LampiranSkPdfViewProps = {
  semester: number
  tahunAjaranNama: string
  rows: KejuaraanRow[]
  orientation: 'landscape' | 'portrait'
  printedAt?: Date
}

function formatWibDateOnly(date: Date): string {
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  })
}

export const LampiranSkPdfView = forwardRef<HTMLDivElement, LampiranSkPdfViewProps>(
  function LampiranSkPdfView(
    { semester, tahunAjaranNama, rows, orientation, printedAt },
    ref
  ) {
    const now = printedAt ?? new Date()
    const semLabel = Number(semester) === 2 ? 'GENAP' : 'GANJIL'
    const sheetWidth = orientation === 'landscape' ? '310mm' : '195mm'

    const groups: {
      kelas_id: string
      kelas_nama: string
      wali_kelas: string
      items: KejuaraanRow[]
    }[] = []
    const byId = new Map<string, number>()

    for (const r of rows) {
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

    return (
      <div
        ref={ref}
        className="sk-pdf-sheet bg-white p-3 text-black"
        style={{
          width: sheetWidth,
          fontFamily: 'Arial, Helvetica, sans-serif',
          fontSize: '10.5pt',
        }}
      >
        <div className="mb-4 text-center">
          <h2 className="text-[13pt] font-bold uppercase tracking-wide underline">
            LAMPIRAN KEPUTUSAN KEJUARAAN EHB
          </h2>
          <p className="mt-1 text-[11pt] font-bold uppercase">
            SEMESTER {semLabel} TAHUN AJARAN {tahunAjaranNama}
          </p>
        </div>

        <table
          className="sk-pdf-table w-full border-collapse border border-black text-[10pt]"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          <thead>
            <tr className="bg-slate-100 text-black">
              <th className="w-[5%] border border-black px-1.5 py-1.5 text-center">No</th>
              <th className="w-[21%] border border-black px-2 py-1.5 text-center">
                Tingkat / Kelas
              </th>
              <th className="w-[6%] border border-black px-1.5 py-1.5 text-center">Juara</th>
              <th className="border border-black px-2 py-1.5 text-left">Nama Santri</th>
              <th className="w-[15%] border border-black px-2 py-1.5 text-center">
                Asrama / Kamar
              </th>
              <th className="w-[9%] border border-black px-1.5 py-1.5 text-center">Jml Nilai</th>
              <th className="w-[9%] border border-black px-1.5 py-1.5 text-center">Rata-rata</th>
            </tr>
          </thead>
          {groups.map((group, gIdx) => (
            <tbody key={group.kelas_id} className="sk-class-group">
              {group.items.map((item, itemIdx) => {
                const asramaKamar = formatAsramaKamar(item.asrama, item.kamar)
                const rataText = formatRataDisplay(item.rata)
                return (
                  <tr key={`${group.kelas_id}-${item.rank}`}>
                    {itemIdx === 0 && (
                      <td
                        rowSpan={group.items.length}
                        className="border border-black px-1.5 py-1.5 text-center align-top font-semibold"
                      >
                        {gIdx + 1}
                      </td>
                    )}
                    {itemIdx === 0 && (
                      <td
                        rowSpan={group.items.length}
                        className="border border-black px-2 py-1.5 text-center align-top"
                      >
                        <div className="font-bold">{group.kelas_nama}</div>
                        <div className="mt-0.5 text-[8.5pt] text-slate-700">
                          {group.wali_kelas}
                        </div>
                      </td>
                    )}
                    <td className="border border-black px-1.5 py-1 text-center font-bold">
                      {item.rank}
                    </td>
                    <td className="border border-black px-2 py-1 font-semibold uppercase leading-snug">
                      {item.santri_nama.trim() || '-'}
                    </td>
                    <td className="border border-black px-2 py-1 text-center">
                      {asramaKamar}
                    </td>
                    <td className="border border-black px-1.5 py-1 text-center">
                      {item.jumlah !== null ? item.jumlah : ''}
                    </td>
                    <td className="border border-black px-1.5 py-1 text-center font-semibold">
                      {rataText}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          ))}
        </table>

        <div className="sk-pdf-signature mt-5 flex items-end justify-between text-[9.5pt]">
          <p className="italic text-slate-500">
            Dicetak pada {formatWibDateOnly(now)} · {groups.length} kelas
          </p>
          <div className="w-60 text-center text-black">
            <p>Sukahideng, {formatWibDateOnly(now)}</p>
            <p className="font-semibold">Sekretaris Pendidikan,</p>
            <div className="h-12" />
            <p className="border-t border-black pt-1 font-bold">
              ........................................
            </p>
          </div>
        </div>
      </div>
    )
  }
)
