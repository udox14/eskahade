'use client'

// Pemisahan tampilan dana setelah cutover Koperasi.
// Pra-Koperasi = penerimaan yang diterima & dipegang Bendahara Pesantren (modul lama / sebelum
// cutover). Data itu tersambung hanya untuk status bayar/tunggakan per santri; statistik, laporan,
// dan riwayat sistem baru tidak menampilkan totalnya supaya pengurus Koperasi tidak bingung.

import { Info } from 'lucide-react'
import { formatFinanceDate } from '@/lib/finance/date-format'
import type { ReportFundInfo } from '@/lib/finance/reports'

export const PRA_KOPERASI_HINT =
  'Diterima Bendahara Pesantren sebelum cutover Koperasi. Uangnya tidak ada di kas Koperasi dan tidak disalurkan dari sini.'

/** Keterangan dana untuk cetak/Excel. */
export function fundViewSummary(fund: ReportFundInfo): string {
  return fund.cutoverActive ? ' | Dana: Koperasi' : ' | Tanpa data modul lama'
}

/** Satu kalimat netral (tanpa angka) yang menjelaskan mengapa penerimaan lama tidak tampil. */
export function FundScopeNotice({ fund }: { fund: ReportFundInfo }) {
  const since = fund.cutoverEffectiveAt ? formatFinanceDate(fund.cutoverEffectiveAt, true) : 'cutover'
  return (
    <p role="note" className="flex items-start gap-2 text-xs text-slate-500">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        {fund.cutoverActive
          ? `Menampilkan dana Koperasi sejak ${since}.`
          : 'Penerimaan dari modul keuangan lama tidak ditampilkan di sini.'}{' '}
        Penerimaan lama dikelola Bendahara Pesantren; status bayar santri tetap lengkap di Status Pembayaran.
      </span>
    </p>
  )
}

export function PraKoperasiBadge({ className = '' }: { className?: string }) {
  return (
    <span
      title={PRA_KOPERASI_HINT}
      className={`inline-flex rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 ${className}`}
    >
      Pra-Koperasi
    </span>
  )
}
