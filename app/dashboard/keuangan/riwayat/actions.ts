'use server'

import { authorizeFinanceFeature } from '@/lib/finance/authorization'

// app/dashboard/keuangan/riwayat/actions.ts
// Server Actions untuk Riwayat Transaksi Global (Fase 9: PRD Bab 30)

import { getSession, getEffectiveRoles } from '@/lib/auth/session'
import { canAccessFeatureForSession } from '@/lib/auth/feature'
import {
  getGlobalTransactionHistory,
  getTransactionDetail as fetchTransactionDetail,
  getHistoryFilterOptions,
  type GlobalTransactionQueryParams,
  type GlobalTransactionHistoryResponse,
  type FilterOptionsData,
} from '@/lib/finance/history'

export interface UserHistoryPermissions {
  canView: boolean
  role: string
}

export interface HistoryActionResponse {
  history: GlobalTransactionHistoryResponse
  filterOptions: FilterOptionsData
  userPermissions: UserHistoryPermissions
}

export async function getGlobalHistoryData(
  params: GlobalTransactionQueryParams
): Promise<GlobalTransactionHistoryResponse> {
  await authorizeFinanceFeature('/dashboard/keuangan/riwayat', false)

  const session = await getSession()
  if (!session) {
    throw new Error('Sesi autentikasi telah berakhir. Silakan login kembali.')
  }

  const roles = getEffectiveRoles(session)
  const isPrivileged =
    roles.includes('admin') ||
    roles.includes('bendahara') ||
    roles.includes('admin_koperasi') ||
    roles.includes('pimpinan') ||
    roles.includes('demo')

  const hasFeatureAccess = await canAccessFeatureForSession(
    session,
    '/dashboard/keuangan/riwayat'
  ).catch(() => false)

  if (!isPrivileged && !hasFeatureAccess) {
    throw new Error('Anda tidak memiliki izin untuk mengakses Riwayat Transaksi.')
  }

  return await getGlobalTransactionHistory(params)
}

export async function getInitialHistoryData(): Promise<HistoryActionResponse> {
  await authorizeFinanceFeature('/dashboard/keuangan/riwayat', false)

  const session = await getSession()
  if (!session) {
    throw new Error('Sesi autentikasi telah berakhir. Silakan login kembali.')
  }

  const roles = getEffectiveRoles(session)
  const isPrivileged =
    roles.includes('admin') ||
    roles.includes('bendahara') ||
    roles.includes('admin_koperasi') ||
    roles.includes('pimpinan') ||
    roles.includes('demo')

  const hasFeatureAccess = await canAccessFeatureForSession(
    session,
    '/dashboard/keuangan/riwayat'
  ).catch(() => false)

  if (!isPrivileged && !hasFeatureAccess) {
    throw new Error('Anda tidak memiliki izin untuk mengakses Riwayat Transaksi.')
  }

  const [history, filterOptions] = await Promise.all([
    getGlobalTransactionHistory({ page: 1, pageSize: 50 }),
    getHistoryFilterOptions(),
  ])

  return {
    history,
    filterOptions,
    userPermissions: {
      canView: true,
      role: session.role || roles[0] || 'bendahara',
    },
  }
}

export async function getTransactionDetail(
  id: string,
  sourceTable: 'PAYMENT' | 'WALLET' | 'DISTRIBUTION' | 'CORRECTION'
) {
  await authorizeFinanceFeature('/dashboard/keuangan/riwayat', false)

  const session = await getSession()
  if (!session) {
    throw new Error('Sesi autentikasi telah berakhir. Silakan login kembali.')
  }

  return await fetchTransactionDetail(id, sourceTable)
}

export async function getReceiptLetterheadAction(documentKey: 'receipt_pembayaran' | 'receipt_penyaluran') {
  await authorizeFinanceFeature('/dashboard/keuangan/riwayat', false)
  const { resolveDocumentLetterhead } = await import('@/lib/print/letterhead-server')
  return resolveDocumentLetterhead(documentKey)
}
