import { guardPage, guardRole } from '@/lib/auth/guard'
import KoperasiCutoverPendingBanner from '@/components/finance/koperasi-cutover-pending-banner'
import { getDashboardData } from './actions'
import DashboardKeuanganContent from './_page-content'

export const dynamic = 'force-dynamic'

export default async function DashboardKeuanganPage() {
  // 1. Otorisasi rute untuk admin, bendahara, dan pimpinan
  try {
    await guardPage('/dashboard/keuangan')
  } catch {
    await guardRole(['admin', 'bendahara', 'admin_koperasi', 'pimpinan'])
  }

  // 2. Ambil data dashboard keuangan awal
  const initialResponse = await getDashboardData()

  return (
    <div className="space-y-4">
      <KoperasiCutoverPendingBanner />
      <DashboardKeuanganContent
        initialData={initialResponse.data}
        userPermissions={initialResponse.userPermissions}
        initialCashSession={initialResponse.activeCashSession}
      />
    </div>
  )
}
