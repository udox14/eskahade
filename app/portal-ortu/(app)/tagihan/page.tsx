import { requirePortalSessionStrict } from '@/lib/portal/session'
import { getPortalStudentBilling } from '@/lib/portal/finance'
import { TagihanClient } from './_tagihan-client'

export const dynamic = 'force-dynamic'

export default async function TagihanPage() {
  const session = await requirePortalSessionStrict()

  // Ambil tagihan authoritative dari Sistem Keuangan Baru
  const billingData = await getPortalStudentBilling(session.santri_id)

  return (
    <div className="px-5 pt-5 pb-40 space-y-4 lg:mx-auto lg:max-w-3xl lg:px-10 lg:pt-10 lg:pb-16">
      <div>
        <h1 className="text-4xl font-bold tracking-tight text-slate-950 dark:text-slate-100">Tagihan</h1>
      </div>

      <TagihanClient billingData={billingData} />
    </div>
  )
}
