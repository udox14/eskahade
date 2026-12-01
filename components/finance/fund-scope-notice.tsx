'use client'

// Pemisahan tampilan dana setelah cutover Koperasi.
// Pra-Koperasi = penerimaan yang diterima & dipegang Bendahara Pesantren (modul lama / sebelum
// cutover). Uang itu tidak ada di kas Koperasi dan tidak bisa disalurkan dari Sistem Keuangan Baru.

import { Info, Landmark } from 'lucide-react'
import { SelectPicker, type SelectPickerOption } from '@/components/ui/select-picker'
import { formatFinanceDate } from '@/lib/finance/date-format'
import type { FundView } from '@/lib/finance/fund-management'
import type { ReportFundInfo } from '@/lib/finance/reports'

export const PRA_KOPERASI_HINT =
  'Diterima Bendahara Pesantren sebelum cutover Koperasi. Uangnya tidak ada di kas Koperasi dan tidak disalurkan dari sini.'

const FUND_VIEW_OPTIONS: SelectPickerOption[] = [
  { value: 'KOPERASI', label: 'Dana Koperasi' },
  { value: 'PRE_KOPERASI', label: 'Pra-Koperasi (Bendahara Pesantren)' },
]

/** Keterangan dana untuk cetak/Excel. Kosong sebelum cutover (semua dana tampil seperti biasa). */
export function fundViewSummary(fund: ReportFundInfo): string {
  if (!fund.cutoverActive) return ''
  return fund.view === 'PRE_KOPERASI'
    ? ' | Dana: Pra-Koperasi (dipegang Bendahara Pesantren, bukan kas Koperasi)'
    : ' | Dana: Koperasi'
}

const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString('id-ID')}`

/** Hanya tampil setelah cutover efektif. */
export function FundViewPicker({
  fund,
  onChange,
  className,
}: {
  fund: ReportFundInfo
  onChange: (view: FundView) => void
  className?: string
}) {
  if (!fund.cutoverActive) return null
  return (
    <SelectPicker
      value={fund.view === 'PRE_KOPERASI' ? 'PRE_KOPERASI' : 'KOPERASI'}
      options={FUND_VIEW_OPTIONS}
      onChange={(val) => onChange(val as FundView)}
      ariaLabel="Pilih pengelola dana"
      className={className}
    />
  )
}

export function FundScopeNotice({
  fund,
  onChange,
}: {
  fund: ReportFundInfo
  onChange: (view: FundView) => void
}) {
  if (!fund.cutoverActive) return null
  const since = fund.cutoverEffectiveAt ? formatFinanceDate(fund.cutoverEffectiveAt, true) : 'cutover'

  if (fund.view === 'PRE_KOPERASI') {
    return (
      <div
        role="note"
        className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <Landmark className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <span className="font-semibold">Arsip Pra-Koperasi.</span> Penerimaan ini diterima dan dipegang
            Bendahara Pesantren (modul lama / sebelum {since}). Uangnya tidak ada di kas Koperasi dan tidak
            disalurkan dari sini. Ditampilkan hanya untuk menelusuri status lunas santri.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange('KOPERASI')}
          className="shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
        >
          Kembali ke dana Koperasi
        </button>
      </div>
    )
  }

  if (fund.hiddenPreKoperasiCount <= 0) return null
  return (
    <div
      role="note"
      className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
        <p>
          Hanya dana Koperasi (sejak {since}). Tidak termasuk {rupiah(fund.hiddenPreKoperasiGross)} dari{' '}
          {fund.hiddenPreKoperasiCount.toLocaleString('id-ID')} penerimaan Pra-Koperasi yang dipegang Bendahara
          Pesantren.
        </p>
      </div>
      <button
        type="button"
        onClick={() => onChange('PRE_KOPERASI')}
        className="shrink-0 font-semibold text-slate-700 underline underline-offset-2 hover:text-slate-900 cursor-pointer"
      >
        Lihat arsip Pra-Koperasi
      </button>
    </div>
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
