// Peringatan untuk layar yang mencatat uang masuk (loket, transfer, top-up) selama cutover
// Koperasi belum berlaku. Pembayaran yang dicatat saat itu berlabel Pra-Koperasi selamanya,
// sehingga tidak bisa disalurkan dan tidak masuk saldo Koperasi.

import Link from 'next/link'
import { AlertTriangle } from 'lucide-react'
import { getFundScope } from '@/lib/finance/fund-management'
import { formatFinanceDate } from '@/lib/finance/date-format'

export default async function KoperasiCutoverPendingBanner() {
  const scope = await getFundScope().catch(() => null)
  if (!scope || scope.cutoverActive) return null
  const scheduled = scope.effectiveAt ? formatFinanceDate(scope.effectiveAt, true) : null

  return (
    <div
      role="note"
      className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <p>
          <span className="font-semibold">
            {scheduled ? `Pengalihan ke Koperasi baru berlaku ${scheduled} WIB.` : 'Pengalihan ke Koperasi belum diatur.'}
          </span>{' '}
          Pembayaran yang dicatat sebelum itu tercatat sebagai Pra-Koperasi (dana Bendahara Pesantren) secara permanen:
          tidak masuk saldo Koperasi dan tidak bisa disalurkan dari sistem ini.
        </p>
      </div>
      <Link
        href="/dashboard/keuangan/tarif"
        className="shrink-0 rounded-md border border-amber-300 bg-white px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
      >
        Atur pengalihan
      </Link>
    </div>
  )
}
