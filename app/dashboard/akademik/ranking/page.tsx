import { guardPage, guardRole } from '@/lib/auth/guard'
import PageContent from './_page-content'

export const dynamic = 'force-dynamic'

export default async function GuardedPage() {
  await guardPage('/dashboard/akademik/ranking')
  await guardRole(['admin', 'sekpen', 'demo'])
  return <PageContent />
}
