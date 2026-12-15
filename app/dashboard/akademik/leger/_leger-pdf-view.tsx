'use client'

import { forwardRef } from 'react'
import type { LegerKelasMeta, LegerKitabCol, LegerSiswaRow } from '@/lib/akademik/leger-utils'

export const LEGER_PDF_PAGE_STYLE = `
  @page {
    size: 330mm 215mm;
    margin: 10mm 10mm 12mm 10mm;
  }
  @media print {
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .leger-pdf-sheet {
      width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      box-shadow: none !important;
    }
    .leger-pdf-table thead {
      display: table-header-group;
    }
    .leger-pdf-table tr {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .leger-pdf-signature {
      break-inside: avoid;
      page-break-inside: avoid;
    }
  }
`

type LegerPdfViewProps = {
  kelasMeta: LegerKelasMeta
  semester: number
  kitab: LegerKitabCol[]
  siswa: LegerSiswaRow[]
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

export const LegerPdfView = forwardRef<HTMLDivElement, LegerPdfViewProps>(
  function LegerPdfView({ kelasMeta, semester, kitab, siswa, printedAt }, ref) {
    const now = printedAt ?? new Date()
    const semesterLabel = semester === 1 ? 'Ganjil' : 'Genap'
    const compactVerticalHeaders = kitab.length > 8
    const denseFont = kitab.length > 14 ? 'text-[8.5px]' : kitab.length > 8 ? 'text-[9.5px]' : 'text-[10.5px]'

    const avgFor = (vals: number[]) =>
      vals.length > 0 ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : '-'
    const maxFor = (vals: number[]) => (vals.length > 0 ? String(Math.max(...vals)) : '-')
    const minFor = (vals: number[]) => (vals.length > 0 ? String(Math.min(...vals)) : '-')

    const kitabsStats = kitab.map(k => {
      const vals = siswa
        .map(s => s.nilai?.[k.id])
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
      return {
        id: k.id,
        avg: avgFor(vals),
        max: maxFor(vals),
        min: minFor(vals),
      }
    })

    const jumlahVals = siswa.map(s => Number(s.jumlah) || 0)
    const rataVals = siswa.map(s => Number(s.rata) || 0)

    return (
      <div
        ref={ref}
        className="leger-pdf-sheet w-[310mm] bg-white p-4 text-slate-900"
        style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}
      >
        {/* Kop Pesantren */}
        <div className="mb-2 flex items-center justify-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logohitam.png"
            alt="Logo Pondok Pesantren Sukahideng"
            width={62}
            height={62}
            className="h-[62px] w-[62px] object-contain"
          />
          <div className="text-center">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-700">
              Lembaga Pendidikan Pondok Pesantren
            </p>
            <h1 className="text-[22px] font-bold leading-tight tracking-wider text-slate-950">
              SUKAHIDENG
            </h1>
            <p className="text-[10.5px] tracking-wide text-slate-700">
              SUKARAME TASIKMALAYA JAWA BARAT
            </p>
          </div>
        </div>

        <div className="mb-[2px] w-full border-t border-slate-900" />
        <div className="mb-3 w-full border-t-[2px] border-slate-900" />

        <div className="mb-2.5 text-center">
          <h2 className="text-[14px] font-bold uppercase tracking-widest text-slate-950">
            Leger Nilai Rapor Santri
          </h2>
        </div>

        {/* Metadata Kelas */}
        <div className="mb-3 grid grid-cols-3 gap-x-6 gap-y-1 rounded border border-slate-300 bg-slate-50 px-3 py-2 text-[10.5px]">
          <div className="flex gap-1.5">
            <span className="w-24 font-semibold text-slate-600">Kelas</span>
            <span>:</span>
            <span className="font-bold text-slate-950">{kelasMeta.nama_kelas}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="w-24 font-semibold text-slate-600">Marhalah</span>
            <span>:</span>
            <span className="font-semibold text-slate-900">{kelasMeta.marhalah_nama}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="w-24 font-semibold text-slate-600">Tahun Ajaran</span>
            <span>:</span>
            <span className="font-semibold text-slate-900">{kelasMeta.tahun_ajaran_nama}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="w-24 font-semibold text-slate-600">Semester</span>
            <span>:</span>
            <span className="font-semibold text-slate-900">{semesterLabel}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="w-24 font-semibold text-slate-600">Wali Kelas</span>
            <span>:</span>
            <span className="font-semibold text-slate-900">{kelasMeta.wali_kelas_nama || '-'}</span>
          </div>
          <div className="flex gap-1.5">
            <span className="w-24 font-semibold text-slate-600">Santri / Kitab</span>
            <span>:</span>
            <span className="font-semibold text-slate-900">
              {siswa.length} Santri · {kitab.length} Kitab
            </span>
          </div>
        </div>

        {/* Tabel Nilai */}
        <table
          className={`leger-pdf-table w-full border-collapse border border-slate-800 ${denseFont}`}
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          <thead>
            <tr className="bg-slate-800 text-white">
              <th className="w-7 border border-slate-700 px-1 py-1.5 text-center">No</th>
              <th className="w-20 border border-slate-700 px-1.5 py-1.5 text-center">NIS</th>
              <th className="min-w-[140px] border border-slate-700 px-2 py-1.5 text-left">
                Nama Santri
              </th>
              {kitab.map(k => (
                <th
                  key={k.id}
                  className={`border border-slate-700 px-1 py-1.5 text-center ${
                    compactVerticalHeaders ? 'h-24 w-8 align-bottom' : 'min-w-[46px]'
                  }`}
                >
                  {compactVerticalHeaders ? (
                    <span
                      className="inline-block whitespace-nowrap font-bold"
                      style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
                    >
                      {k.nama}
                    </span>
                  ) : (
                    <span className="font-bold leading-tight">{k.nama}</span>
                  )}
                </th>
              ))}
              <th className="w-12 border border-slate-700 bg-orange-800 px-1 py-1.5 text-center">
                JML
              </th>
              <th className="w-12 border border-slate-700 bg-blue-800 px-1 py-1.5 text-center">
                RATA
              </th>
              <th className="w-10 border border-slate-700 bg-emerald-800 px-1 py-1.5 text-center">
                RANK
              </th>
              <th className="w-20 border border-slate-700 bg-indigo-900 px-1 py-1.5 text-center">
                PREDIKAT
              </th>
            </tr>
          </thead>
          <tbody>
            {siswa.map((s, idx) => {
              const rankNum = typeof s.rank === 'number' ? s.rank : Number(s.rank)
              const isTop3 = Number.isInteger(rankNum) && rankNum >= 1 && rankNum <= 3
              const rowClass = isTop3
                ? 'bg-amber-50/80'
                : idx % 2 === 1
                  ? 'bg-slate-50'
                  : 'bg-white'
              return (
                <tr key={s.id} className={rowClass}>
                  <td className="border border-slate-300 px-1 py-1 text-center text-slate-600">
                    {idx + 1}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-1 text-center font-mono text-slate-700">
                    {s.nis}
                  </td>
                  <td
                    className={`border border-slate-300 px-2 py-1 text-left ${
                      isTop3 ? 'font-bold text-slate-950' : 'font-medium text-slate-900'
                    }`}
                  >
                    {s.nama}
                  </td>
                  {kitab.map(k => {
                    const val = s.nilai?.[k.id]
                    const hasVal = typeof val === 'number' && Number.isFinite(val)
                    return (
                      <td
                        key={k.id}
                        className={`border border-slate-300 px-1 py-1 text-center ${
                          hasVal ? 'font-semibold text-slate-900' : 'text-slate-400'
                        }`}
                      >
                        {hasVal ? val : '–'}
                      </td>
                    )
                  })}
                  <td className="border border-slate-300 bg-orange-50/70 px-1 py-1 text-center font-bold text-orange-950">
                    {s.jumlah}
                  </td>
                  <td className="border border-slate-300 bg-blue-50/70 px-1 py-1 text-center font-bold text-blue-950">
                    {Number(s.rata).toFixed(2)}
                  </td>
                  <td className="border border-slate-300 bg-emerald-50/70 px-1 py-1 text-center font-bold text-emerald-950">
                    {isTop3 ? (
                      <span className="inline-block rounded bg-amber-200 px-1.5 py-0.5 text-amber-950">
                        {s.rank}
                      </span>
                    ) : (
                      s.rank
                    )}
                  </td>
                  <td className="border border-slate-300 px-1 py-1 text-center font-semibold text-indigo-950">
                    {s.predikat}
                  </td>
                </tr>
              )
            })}

            {siswa.length > 0 && (
              <>
                <tr className="border-t-2 border-slate-800 bg-slate-100 font-bold">
                  <td colSpan={3} className="border border-slate-400 px-2 py-1 text-center">
                    RATA-RATA KELAS
                  </td>
                  {kitabsStats.map(st => (
                    <td key={st.id} className="border border-slate-400 px-1 py-1 text-center">
                      {st.avg}
                    </td>
                  ))}
                  <td className="border border-slate-400 px-1 py-1 text-center">
                    {avgFor(jumlahVals)}
                  </td>
                  <td className="border border-slate-400 px-1 py-1 text-center">
                    {avgFor(rataVals)}
                  </td>
                  <td colSpan={2} className="border border-slate-400 px-1 py-1 text-center" />
                </tr>
                <tr className="bg-slate-50 font-semibold">
                  <td colSpan={3} className="border border-slate-400 px-2 py-1 text-center">
                    NILAI TERTINGGI
                  </td>
                  {kitabsStats.map(st => (
                    <td key={st.id} className="border border-slate-400 px-1 py-1 text-center">
                      {st.max}
                    </td>
                  ))}
                  <td className="border border-slate-400 px-1 py-1 text-center">
                    {maxFor(jumlahVals)}
                  </td>
                  <td className="border border-slate-400 px-1 py-1 text-center">
                    {siswa.length > 0 ? Math.max(...rataVals).toFixed(2) : '-'}
                  </td>
                  <td colSpan={2} className="border border-slate-400 px-1 py-1 text-center" />
                </tr>
                <tr className="border-b-2 border-slate-800 bg-slate-100 font-semibold">
                  <td colSpan={3} className="border border-slate-400 px-2 py-1 text-center">
                    NILAI TERENDAH
                  </td>
                  {kitabsStats.map(st => (
                    <td key={st.id} className="border border-slate-400 px-1 py-1 text-center">
                      {st.min}
                    </td>
                  ))}
                  <td className="border border-slate-400 px-1 py-1 text-center">
                    {minFor(jumlahVals)}
                  </td>
                  <td className="border border-slate-400 px-1 py-1 text-center">
                    {siswa.length > 0 ? Math.min(...rataVals).toFixed(2) : '-'}
                  </td>
                  <td colSpan={2} className="border border-slate-400 px-1 py-1 text-center" />
                </tr>
              </>
            )}
          </tbody>
        </table>

        {/* Footer & Tanda Tangan */}
        <div className="leger-pdf-signature mt-4 flex items-end justify-between text-[10.5px]">
          <p className="text-[9.5px] italic text-slate-500">
            Dicetak melalui Sistem Akademik Eskahade pada {formatWibDateTime(now)} WIB · Pembagi rata-rata: {kitab.length} kitab aktif
          </p>
          <div className="w-60 text-center">
            <p className="text-slate-800">Sukahideng, {formatWibDateOnly(now)}</p>
            <p className="font-semibold text-slate-800">Wali Kelas,</p>
            <div className="h-14" />
            <p className="border-t border-slate-900 pt-1 font-bold uppercase text-slate-950">
              {kelasMeta.wali_kelas_nama || '........................................'}
            </p>
          </div>
        </div>
      </div>
    )
  }
)
