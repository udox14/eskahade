import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getPortalSession } from '@/lib/portal/session'
import { AuthShell } from '@/components/shared/auth-shell'
import { LoginForm } from './_login-form'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Masuk Wali Santri — ESKAHADE',
}

export default async function PortalLoginPage() {
  const session = await getPortalSession()
  if (session) redirect('/portal-ortu/beranda')

  return (
    <AuthShell
      title="Portal Wali Santri"
      subtitle="Kehadiran, catatan pelanggaran, dan tagihan anak Anda."
      switchPrompt="Pengurus atau guru?"
      switchHref="/login"
      switchLabel="Masuk di sini"
    >
      <LoginForm />
    </AuthShell>
  )
}
