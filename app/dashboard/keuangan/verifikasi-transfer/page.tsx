import { guardPage } from '@/lib/auth/guard'
import KoperasiCutoverPendingBanner from '@/components/finance/koperasi-cutover-pending-banner'
import { getTransferQueueAction } from './actions'
import VerifikasiTransferContent from './_page-content'

export const dynamic = 'force-dynamic'

export default async function VerifikasiTransferPage() {
  await guardPage('/dashboard/keuangan/verifikasi-transfer')
  const initialData = await getTransferQueueAction({ status: 'MENUNGGU_VERIFIKASI' })
  return (
    <div className="space-y-4">
      <KoperasiCutoverPendingBanner />
      <VerifikasiTransferContent initialData={initialData} />
    </div>
  )
}
