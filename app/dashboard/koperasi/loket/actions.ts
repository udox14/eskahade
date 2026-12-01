'use server'

import { assertCredentialsModuleEnabled } from '@/lib/finance/credentials-switch'
import { ensureStudentBilling } from '@/lib/finance/billing'
import { collectibleBillingSql } from '@/lib/finance/billing-legacy'
import { billingPhase, dueBillingSql, advanceBillingPeriods } from '@/lib/finance/billing-periods'

import { query, queryOne, execute, batch, generateId, now } from '@/lib/db'
import {
  getSession,
  getEffectiveRoles,
  hasFinanceMutateRole,
  isDemoSandboxRequest,
} from '@/lib/auth/session'
import { canAccessFeatureForSession } from '@/lib/auth/feature'
import { getLastClosedCashSession } from '@/lib/finance/cash-session'
import { listTransferAccounts } from '@/lib/finance/transfer-config'
import {
  CASH_TRANSFER_LABEL,
  CASH_TRANSFER_PROOF_MAX_BYTES,
  listCashTransfersForSession,
  recordCashTransfer,
  voidCashTransfer,
  type CashTransferDirection,
  type CashTransferRow,
} from '@/lib/finance/cash-transfers'
import {
  getActiveCashSession,
  openCashSession,
  closeCashSession,
  recordCashInToSession,
  recordCashOutFromSession,
  getCashSessionSummary,
  getCashSessionHistory,
  type FinanceCashSession,
  type CashSessionTransactionSummary,
} from '@/lib/finance/cash-session'
import {
  findCardByToken,
  getActiveCard,
  type FinanceCredential,
} from '@/lib/finance/cards'
import {
  getStudentPinStatus,
  verifyStudentPin,
  resetStudentPin,
  setStudentPin,
  validatePinFormat,
  generateRandomPin,
  type PinStatus,
} from '@/lib/finance/pins'

import {
  getStudentWalletBalance,
  evaluateWalletLimit,
  recordWalletMutation,
  type WalletLimitEvaluation,
} from '@/lib/finance/wallet'
import { financeWritePlan } from '@/lib/finance/write-plan'
import { walletMutationStatements } from '@/lib/finance/wallet-statements'
import { operationIdentity, operationReplay, operationStatement, hashPinAuthorization } from '@/lib/finance/operation'
import { rupiah, sumRupiah } from '@/lib/finance/money'
import { assertSantriBillable, nonBillableSantriSqlPredicate } from '@/lib/finance/non-billable-santri'
import { createPaymentOrder } from '@/lib/finance/orders'
import { recordOrderPayment } from '@/lib/finance/payments'
import { financeNotices, kickNotificationDispatch } from '@/lib/notifications/runtime'
import { outboxIdsOf } from '@/lib/notifications/outbox'
import { cashTopupNotices, paymentReceivedNotices } from '@/lib/notifications/finance-events'
import { FINANCE_ITEM_LABELS, type FinanceItemType } from '@/lib/finance/types'

// â”€â”€â”€ TIPE DATA INTERFACE LOKET â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export interface StudentLoketProfile {
  id: string
  nis: string
  namaLengkap: string
  jenisKelamin: string
  asrama: string | null
  kamar: string | null
  kelas?: string | null
  fotoUrl: string | null
  statusGlobal: string
  card: FinanceCredential | null
  pinStatus: PinStatus
}

export interface StudentLoketFinancials {
  billingWarnings: string[]
  advancePeriods: string[]
  balance: number
  cachedBalance: number
  isSynced: boolean
  limits: WalletLimitEvaluation
  unpaidObligations: Array<{
    billingPhase: 'PAST' | 'CURRENT' | 'UPCOMING'
    id: string
    itemType: string
    itemLabel: string
    period: string
    amountExpected: number
    amountExempted: number
    amountPaid: number
    remaining: number
    installmentRule: 'ALLOWED' | 'DISALLOWED'
    providerName: string | null
  }>
}

export interface LoketWithdrawalInput {
  santriId: string
  amount: number
  verificationToken: string
  idempotencyKey: string
  notes?: string
}

export interface LoketWithdrawalReceipt {
  receiptNumber: string
  type: 'WITHDRAWAL'
  santri: {
    id: string
    nis: string
    namaLengkap: string
    asrama: string | null
    kamar: string | null
  }
  amount: number
  balanceBefore: number
  balanceAfter: number
  remainingDailyQuota: number
  timestamp: string
  operatorName: string
  sessionCode: string
  notes?: string | null
}

export type LoketItemType = FinanceItemType | 'UANG_JAJAN'

export interface LoketPaymentItemInput {
  obligationId?: string | null
  itemType: LoketItemType
  amount: number
}

export interface LoketPaymentInput {
  santriId: string
  items: LoketPaymentItemInput[]
  idempotencyKey: string
  notes?: string
}

export interface LoketPaymentReceipt {
  receiptNumber: string
  type: 'PAYMENT_OR_DEPOSIT'
  santri: {
    id: string
    nis: string
    namaLengkap: string
    asrama: string | null
    kamar: string | null
  }
  grossAmount: number
  timestamp: string
  operatorName: string
  sessionCode: string
  items: Array<{
    itemType: string
    itemLabel: string
    period?: string | null
    amount: number
  }>
  walletBalanceAfter?: number | null
}

export interface LoketSessionTransactionItem {
  id: string
  type: 'WITHDRAWAL' | 'PAYMENT' | 'TOPUP_CASH' | 'BANK_TO_CASH' | 'CASH_TO_BANK'
  typeLabel: string
  amount: number
  santriNama: string
  santriNis: string
  referenceId: string | null
  createdAt: string
  operatorName?: string | null
}

// In-flight concurrency maps
// Financial operation identity and PIN authorization are durable in D1.

// â”€â”€â”€ OTORISASI OPERATOR LOKET (SERVER-SIDE RBAC) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

const ALLOWED_VIEW_ROLES = [
  'admin',
  'bendahara',
  'admin_koperasi',
  'petugas_koperasi',
  'pimpinan',
  'tester',
  'demo',
]

export async function authorizeLoketOperator(requireMutate = false): Promise<{
  userId: string
  roles: string[]
  operatorName: string
  isViewOnly: boolean
}> {
  const session = await getSession()
  if (!session) {
    throw new Error('Sesi telah berakhir. Silakan masuk kembali.')
  }

  const roles = getEffectiveRoles(session)
  if (roles.length === 0) {
    throw new Error('Akses ditolak: Pengguna tidak memiliki role yang valid.')
  }

  // Cek apakah memiliki role yang diizinkan untuk melihat/mengakses modul loket
  const hasAllowedRole = roles.some(r => ALLOWED_VIEW_ROLES.includes(r))
  if (!hasAllowedRole) {
    throw new Error('Akses ditolak: Anda tidak memiliki hak akses modul Loket Kasir.')
  }

  // Cek fitur akses jika rute sudah terdaftar
  try {
    const hasFeature = await canAccessFeatureForSession(session, '/dashboard/koperasi/loket')
    if (!hasFeature && !roles.includes('admin') && !roles.includes('admin_koperasi') && !roles.includes('petugas_koperasi') && !roles.includes('demo')) {
      throw new Error('Akses ditolak: Anda tidak memiliki wewenang untuk membuka Loket Kasir.')
    }
  } catch (err: unknown) {
    // Jika canAccessFeatureForSession gagal karena rute belum termigrasi di remote,
    // fallback ke role check ketat
    if (!hasAllowedRole) throw err
  }

  // Role 'demo' hanya boleh menulis bila request benar-benar dilayani DEMO_DB.
  const demoRunsInSandbox = isDemoSandboxRequest(session)
  const isViewOnly =
    roles.includes('pimpinan') || roles.includes('tester') || !hasFinanceMutateRole(roles, demoRunsInSandbox)
  if (requireMutate && isViewOnly) {
    throw new Error('Akses ditolak: Akun dengan peran ini hanya memiliki hak melihat (view-only).')
  }

  const operatorName = session.full_name || session.email || 'Petugas Loket'

  return {
    userId: session.id,
    roles,
    operatorName,
    isViewOnly,
  }
}

// â”€â”€â”€ INITIAL DATA & CASH SESSION â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Mengambil initial state untuk halaman Loket Kasir:
 * Status sesi kas operator, saldo kas fisik di laci, dan izin user.
 */
export interface LoketCashAccountOption {
  id: string
  label: string
}

export async function getLoketInitialData(): Promise<{
  activeSession: FinanceCashSession | null
  summary: CashSessionTransactionSummary | null
  isViewOnly: boolean
  operator: { id: string; name: string; roles: string[] }
  /** Sisa fisik sesi terakhir: acuan kas awal sesi berikutnya. */
  lastClosedSession: { sessionCode: string; actualClosingBalance: number; closedAt: string | null } | null
  /** Rekening Koperasi aktif untuk Mutasi Kas Bank ↔ Tunai. */
  cashAccounts: LoketCashAccountOption[]
}> {
  const { userId, roles, operatorName, isViewOnly } = await authorizeLoketOperator()

  const [activeSession, lastClosed, accounts] = await Promise.all([
    getActiveCashSession(userId),
    getLastClosedCashSession(userId),
    listTransferAccounts({ activeOnly: true }),
  ])
  let summary: CashSessionTransactionSummary | null = null

  if (activeSession) {
    summary = await getCashSessionSummary(activeSession.id)
  }

  return {
    activeSession,
    summary,
    isViewOnly,
    lastClosedSession: lastClosed && lastClosed.actual_closing_balance !== null
      ? { sessionCode: lastClosed.session_code, actualClosingBalance: lastClosed.actual_closing_balance, closedAt: lastClosed.closed_at }
      : null,
    cashAccounts: accounts.map(account => ({
      id: account.id,
      label: `${account.bank_name} · ${account.account_number} · a.n. ${account.account_holder}`,
    })),
    operator: {
      id: userId,
      name: operatorName,
      roles,
    },
  }
}

/**
 * Membuka sesi kas baru untuk operator.
 */
export async function openLoketCashSession(
  openingBalance: number,
  notes?: string
): Promise<FinanceCashSession> {
  const { userId } = await authorizeLoketOperator(true)
  return openCashSession(userId, openingBalance, notes)
}

/**
 * Menutup sesi kas dengan penghitungan fisik uang kas riil di laci loket
 * dan kalkulasi selisih (PRD #23).
 */
export async function closeLoketCashSession(
  sessionId: string,
  actualClosingBalance: number,
  notes?: string
): Promise<FinanceCashSession> {
  const { userId } = await authorizeLoketOperator(true)
  return closeCashSession(sessionId, userId, actualClosingBalance, notes)
}

// â”€â”€â”€ PENCARIAN SANTRI & IDENTIFIKASI â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

export interface LoketStudentSearchOption {
  id: string
  nis: string
  namaLengkap: string
  asrama: string | null
  kamar: string | null
  fotoUrl: string | null
}

/**
 * Pencarian cepat santri aktif (billable) di Loket berdasarkan nama atau NIS.
 */
export async function searchStudentsForLoket(
  queryStr: string
): Promise<LoketStudentSearchOption[]> {
  await authorizeLoketOperator()
  const clean = queryStr.trim()
  if (clean.length < 2) return []

  const term = `%${clean}%`
  const rows = await query<{
    id: string
    nis: string
    nama_lengkap: string
    asrama: string | null
    kamar: string | null
    foto_url: string | null
  }>(
    `SELECT id, nis, nama_lengkap, asrama, kamar, foto_url
     FROM santri
     WHERE status_global = 'aktif'
       AND ${nonBillableSantriSqlPredicate('asrama')}
       AND (nama_lengkap LIKE ? OR nis LIKE ?)
     ORDER BY
       CASE WHEN nis = ? THEN 0 WHEN nis LIKE ? THEN 1 ELSE 2 END,
       nama_lengkap ASC
     LIMIT 10`,
    [term, term, clean, `${clean}%`]
  )

  return rows.map((r) => ({
    id: r.id,
    nis: r.nis,
    namaLengkap: r.nama_lengkap,
    asrama: r.asrama,
    kamar: r.kamar,
    fotoUrl: r.foto_url,
  }))
}

/**
 * Mencari santri untuk loket:
 * Mendukung input NIS, ID, atau token kartu lama.
 * Mengembalikan foto besar, profil, status keaktifan kartu, dan status PIN.
 */
export async function lookupStudentForLoket(
  identifier: string
): Promise<StudentLoketProfile | null> {
  await authorizeLoketOperator()
  const clean = identifier.trim()
  if (!clean) return null

  let studentId: string | null = null
  let card: FinanceCredential | null = null

  // 1. Coba pencarian via Card Token (jika diawali "crd_" atau jika cocok di finance_credentials)
  const cardWithStudent = await findCardByToken(clean)
  if (cardWithStudent) {
    studentId = cardWithStudent.santri_id
    card = {
      id: cardWithStudent.id,
      santri_id: cardWithStudent.santri_id,
      card_token: cardWithStudent.card_token,
      status: cardWithStudent.status,
      issued_at: cardWithStudent.issued_at,
      issued_by: cardWithStudent.issued_by,
      revoked_at: cardWithStudent.revoked_at,
      revoked_by: cardWithStudent.revoked_by,
      revocation_reason: cardWithStudent.revocation_reason,
      created_at: cardWithStudent.created_at,
      updated_at: cardWithStudent.updated_at,
    }
  } else {
    // 2. Fallback pencarian santri via NIS atau ID
    const student = await queryOne<{ id: string }>(
      `SELECT id FROM santri WHERE nis = ? OR id = ? LIMIT 1`,
      [clean, clean]
    )
    if (student) {
      studentId = student.id
      card = await getActiveCard(student.id)
    }
  }

  if (!studentId) return null

  // 3. Ambil data lengkap santri
  const student = await queryOne<{
    id: string
    nis: string
    nama_lengkap: string
    jenis_kelamin: string
    asrama: string | null
    kamar: string | null
    foto_url: string | null
    status_global: string
  }>(
    `SELECT id, nis, nama_lengkap, jenis_kelamin, asrama, kamar, foto_url, status_global
     FROM santri
     WHERE id = ?`,
    [studentId]
  )

  if (!student) return null

  // 4. Ambil status PIN santri
  const pinStatus = await getStudentPinStatus(studentId)

  return {
    id: student.id,
    nis: student.nis,
    namaLengkap: student.nama_lengkap,
    jenisKelamin: student.jenis_kelamin,
    asrama: student.asrama,
    kamar: student.kamar,
    fotoUrl: student.foto_url,
    statusGlobal: student.status_global,
    card,
    pinStatus,
  }
}

// â”€â”€â”€ VERIFIKASI PIN SANTRI â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Memverifikasi PIN santri di loket:
 * Melindungi dari brute-force (3x gagal -> temporary lockout 15 menit).
 * Jika berhasil, menghasilkan token verifikasi sementara (5 menit) untuk autorisasi penarikan.
 */
export async function verifyStudentLoketPin(
  santriId: string,
  pin: string
): Promise<{
  verified: boolean
  verificationToken?: string
  locked: boolean
  remainingLockSeconds?: number
  attemptsLeft: number
}> {
  await assertCredentialsModuleEnabled()
  const {userId} = await authorizeLoketOperator(true)
  const token = generateId()
  const result = await verifyStudentPin(santriId, pin, { authorization: {
    tokenHash: hashPinAuthorization(token), operatorId: userId,
    expiresAt: new Date(Date.now()+5*60*1000).toISOString(),
  } })

  if (result.verified) {
    return {
      verified: true,
      verificationToken: token,
      locked: false,
      remainingLockSeconds: 0,
      attemptsLeft: 3,
    }
  }

  return {
    verified: false,
    locked: result.locked,
    remainingLockSeconds: result.remainingLockSeconds,
    attemptsLeft: result.attemptsLeft,
  }
}

// â”€â”€â”€ UBAH & RESET PIN SANTRI DI LOKET â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Santri mengubah PIN di loket secara mandiri dengan memasukkan PIN lama.
 * Memverifikasi PIN lama terlebih dahulu; jika sah, mengupdate hash PIN baru.
 */
export async function changeStudentPinAtLoketAction(
  santriId: string,
  oldPin: string,
  newPin: string,
  confirmPin: string
): Promise<{ success: boolean; message: string }> {
  await assertCredentialsModuleEnabled()
  const { userId } = await authorizeLoketOperator(true)

  const cleanOld = String(oldPin ?? '').trim()
  const cleanNew = String(newPin ?? '').trim()
  const cleanConfirm = String(confirmPin ?? '').trim()

  if (!cleanOld) throw new Error('PIN lama santri wajib diisi.')
  if (cleanNew !== cleanConfirm) throw new Error('Konfirmasi PIN baru tidak sama dengan PIN baru.')
  validatePinFormat(cleanNew)

  // Cek status PIN saat ini
  const status = await getStudentPinStatus(santriId)
  if (status.isLocked) {
    throw new Error('PIN santri sedang terkunci karena terlalu sering salah memasukkan PIN. Harap gunakan fitur Reset PIN Petugas.')
  }
  if (!status.hasPin) {
    throw new Error('Santri belum memiliki PIN terdaftar. Harap lakukan inisialisasi / reset PIN oleh petugas.')
  }

  // Verifikasi PIN lama
  const verifyResult = await verifyStudentPin(santriId, cleanOld, { replacement: {
    pin: cleanNew, updatedBy: userId, reason: 'Diubah di loket atas permintaan santri',
  } })
  if (!verifyResult.verified) {
    if (verifyResult.locked) {
      throw new Error('PIN santri sekarang terkunci sementara karena salah memasukkan PIN 3 kali.')
    }
    throw new Error(`PIN lama santri salah. Sisa kesempatan: ${verifyResult.attemptsLeft} kali.`)
  }

  return { success: true, message: 'PIN santri berhasil diubah.' }
}

/**
 * Petugas loket / admin mereset PIN santri darurat (karena lupa / terkunci).
 * Menghasilkan PIN acak 6 digit baru secara kriptografis (Web Crypto API),
 * menyimpan hash PBKDF2 di database, dan mengembalikan PIN plaintext satu kali
 * untuk diberikan / dicetak struk oleh petugas.
 */
export async function resetStudentPinAtLoketAction(
  santriId: string,
  reason: string
): Promise<{ success: boolean; newPlaintextPin: string; message: string }> {
  await assertCredentialsModuleEnabled()
  const { userId, operatorName } = await authorizeLoketOperator(true)

  const cleanReason = String(reason ?? '').trim()
  if (!cleanReason) {
    throw new Error('Alasan reset PIN darurat wajib diisi oleh petugas.')
  }

  const student = await queryOne<{ id: string; nama_lengkap: string; nis: string }>(
    `SELECT id, nama_lengkap, nis FROM santri WHERE id = ?`,
    [santriId]
  )
  if (!student) {
    throw new Error(`Santri dengan ID "${santriId}" tidak ditemukan.`)
  }

  // Generate PIN acak 6-digit yang aman
  const newPin = generateRandomPin()

  // Update / Set PIN santri & catat audit log dengan performer petugas
  await setStudentPin(santriId, newPin, userId, {
    reason: `Reset PIN darurat oleh kasir (${operatorName}): ${cleanReason}`,
  })

  return {
    success: true,
    newPlaintextPin: newPin,
    message: 'PIN santri berhasil di-reset menjadi PIN baru.',
  }
}

// â”€â”€â”€ KEUANGAN & OBLIGASI SANTRI DI LOKET â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€


/**
 * Mengambil data finansial santri setelah verifikasi identitas:
 * Saldo uang jajan, limit harian & sisa kuota, serta daftar tagihan belum lunas.
 */
export async function getStudentLoketAccountData(
  santriId: string,
  selectedPeriod?: string
): Promise<StudentLoketFinancials> {
  const { isViewOnly } = await authorizeLoketOperator()
  if (selectedPeriod && isViewOnly) throw new Error('Akses ditolak: akun hanya boleh membaca.')
  const issuance = isViewOnly ? null : await ensureStudentBilling(santriId,selectedPeriod)

  const { balance, cachedBalance } = await getStudentWalletBalance(santriId)
  const limits = await evaluateWalletLimit(santriId)

  // Ambil kewajiban yang belum lunas
  const rows = await query<{
    id: string
    item_type: string
    period: string
    amount_expected: number
    amount_exempted: number
    amount_paid: number
    installment_rule: string | null
    provider_name: string | null
  }>(
    `SELECT o.id, o.item_type, o.period, o.amount_expected, o.amount_exempted, o.amount_paid,
            t.installment_rule, j.nama_jasa AS provider_name
     FROM finance_obligations o
     LEFT JOIN finance_tariffs t ON o.tariff_id = t.id
     LEFT JOIN master_jasa j ON o.provider_id = j.id
     WHERE o.santri_id = ? AND o.status IN ('UNPAID', 'PARTIALLY_PAID') AND ${collectibleBillingSql('o')} AND (${dueBillingSql('o')} OR o.period=?)
     ORDER BY o.period ASC, o.item_type ASC`,
    [santriId,selectedPeriod ?? '']
  )

  const unpaidObligations = rows.map(r => {
    const effectiveExpected = Math.max(0, r.amount_expected - r.amount_exempted)
    const remaining = Math.max(0, effectiveExpected - r.amount_paid)
    const rule = r.item_type === 'USPP'
      ? 'ALLOWED'
      : r.item_type === 'SPP'
      ? 'DISALLOWED'
      : ((r.installment_rule as 'ALLOWED' | 'DISALLOWED') || 'DISALLOWED')

    return {
      id: r.id,
      billingPhase: billingPhase(r.item_type,r.period),
      itemType: r.item_type,
      itemLabel: FINANCE_ITEM_LABELS[r.item_type as FinanceItemType] ?? r.item_type,
      period: r.period,
      amountExpected: r.amount_expected,
      amountExempted: r.amount_exempted,
      amountPaid: r.amount_paid,
      remaining,
      installmentRule: rule,
      providerName: r.provider_name,
    }
  })

  return {
    billingWarnings: issuance?.warnings ?? [],
    advancePeriods: advanceBillingPeriods(),
    balance,
    cachedBalance,
    isSynced: balance === cachedBalance,
    limits,
    unpaidObligations,
  }
}

// â”€â”€â”€ EKSEKUSI PENCAIRAN UANG JAJAN (WITHDRAWAL) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Mengeksekusi penarikan uang jajan santri di loket:
 * 1. Validasi sesi kas aktif operator.
 * 2. Validasi token verifikasi PIN santri.
 * 3. Validasi kartu santri berstatus ACTIVE.
 * 4. Validasi saldo mencukupi dan tidak melebihi sisa kuota limit harian.
 * 5. Perekaman mutasi buku besar finance_wallet_ledger ('WITHDRAWAL_LOKET', direction 'OUT').
 * 6. Pembaruan pengeluaran sesi kas (recordCashOutFromSession).
 * 7. Mengembalikan bukti struk transaksi.
 */
export async function executeLoketWithdrawal(
  input: LoketWithdrawalInput
): Promise<LoketWithdrawalReceipt> {
  await assertCredentialsModuleEnabled()
  const { userId, operatorName } = await authorizeLoketOperator(true)

  const amount = rupiah(input.amount)
  const identity=operationIdentity('LOKET_WITHDRAWAL',userId,input.idempotencyKey,[input.santriId,amount,input.verificationToken,input.notes||null])
  const replay=await operationReplay<LoketWithdrawalReceipt>(identity)
  if(replay) return replay
  const activeSession=await getActiveCashSession(userId)
  if(!activeSession) throw new Error('Buka sesi kas terlebih dahulu.')

  // 2. Validasi Santri & Kartu Aktif
  const student = await queryOne<{
    id: string
    nis: string
    nama_lengkap: string
    status_global: string
    asrama: string | null
    kamar: string | null
  }>(
    `SELECT id, nis, nama_lengkap, status_global, asrama, kamar FROM santri WHERE id = ?`,
    [input.santriId]
  )
  if (!student) {
    throw new Error(`Santri dengan ID "${input.santriId}" tidak ditemukan.`)
  }
  if (student.status_global !== 'aktif') {
    throw new Error(`Santri tidak aktif (status: ${student.status_global}).`)
  }

  const activeCard = await getActiveCard(input.santriId)
  if (!activeCard || activeCard.status !== 'ACTIVE') {
    throw new Error('Santri tidak memiliki kartu fisik aktif. Harap hubungi admin koperasi.')
  }

  // 3. Validasi Limit Penarikan Harian Bertingkat
  const limitEval = await evaluateWalletLimit(input.santriId)
  if (amount > limitEval.remainingDailyQuota) {
    throw new Error(
      `Nominal Rp${amount.toLocaleString('id-ID')} melebihi sisa kuota penarikan harian santri (Sisa limit: Rp${limitEval.remainingDailyQuota.toLocaleString('id-ID')}).`
    )
  }

  const executionPromise = (async (): Promise<LoketWithdrawalReceipt> => {
    const balance = await getStudentWalletBalance(input.santriId)
    const wallet=walletMutationStatements({santriId:input.santriId,direction:'OUT',movementType:'WITHDRAWAL_LOKET',amount,
      cashSessionId:activeSession.id,operatorId:userId,referenceId:identity.key,notes:input.notes||'Pencairan uang jajan di loket kasir'})
    const ledgerEntry={id:wallet.id,created_at:wallet.timestamp,balance_before:balance.balance,balance_after:balance.balance-amount,notes:input.notes||null}
    const receiptNumber = `WD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${ledgerEntry.id.slice(-6).toUpperCase()}`

    const receipt: LoketWithdrawalReceipt = {
      receiptNumber,
      type: 'WITHDRAWAL',
      santri: {
        id: student.id,
        nis: student.nis,
        namaLengkap: student.nama_lengkap,
        asrama: student.asrama,
        kamar: student.kamar,
      },
      amount,
      balanceBefore: ledgerEntry.balance_before,
      balanceAfter: ledgerEntry.balance_after,
      remainingDailyQuota: Math.max(0, limitEval.remainingDailyQuota - amount),
      timestamp: ledgerEntry.created_at,
      operatorName,
      sessionCode: activeSession.session_code,
      notes: ledgerEntry.notes,
    }
    try {
      await batch([operationStatement(identity,receipt,{santriId:input.santriId,amount,cashSessionId:activeSession.id,pinTokenHash:hashPinAuthorization(input.verificationToken),expectedWalletBalance:balance.balance}),
        ...wallet.statements,
        {sql:`UPDATE finance_cash_sessions SET total_cash_out=total_cash_out+?,expected_closing_balance=expected_closing_balance-?,updated_at=? WHERE id=?`,params:[amount,amount,now(),activeSession.id]}])
    } catch(error) { const committed=await operationReplay<LoketWithdrawalReceipt>(identity); if(committed)return committed; throw error }
    return receipt
  })()

  return executionPromise

}

// â”€â”€â”€ EKSEKUSI PENYETORAN / PEMBAYARAN LOKET â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Mengeksekusi penerimaan setoran uang jajan tunai atau pembayaran tagihan di loket:
 * 1. Menggunakan Payment Order Engine & Pembayaran Tunai Fase 3A/4C.
 * 2. Mendukung item tagihan sekolah (SPP, Makan, Cuci, dll.) dan/atau setoran UANG_JAJAN tunai.
 * 3. Jika memuat UANG_JAJAN, mencatat mutasi buku besar finance_wallet_ledger ('TOPUP_CASH', direction 'IN').
 * 4. Mengkinikan penerimaan kas pada Sesi Kas aktif (recordCashInToSession).
 * 5. Mengembalikan struk penerimaan pembayaran.
 */
export async function executeLoketDepositOrPayment(
  input: LoketPaymentInput
): Promise<LoketPaymentReceipt> {
  const { userId, operatorName } = await authorizeLoketOperator(true)

  if (!input.items || input.items.length === 0) {
    throw new Error('Pilih minimal 1 pos yang akan disetor atau dibayar.')
  }

  input.items.forEach(item=>rupiah(item.amount))
  const identity=operationIdentity('LOKET_DEPOSIT',userId,input.idempotencyKey,[input.santriId,input.items,input.notes||null])
  const replay=await operationReplay<LoketPaymentReceipt>(identity)
  if(replay)return replay
  const activeSession = await getActiveCashSession(userId)
  if (!activeSession) {
    throw new Error('Tidak ada sesi kas yang aktif. Buka sesi kas terlebih dahulu sebelum menerima pembayaran.')
  }

  const student = await queryOne<{
    id: string
    nis: string
    nama_lengkap: string
    asrama: string | null
    kamar: string | null
    status_global: string
  }>(
    `SELECT id, nis, nama_lengkap, asrama, kamar, status_global FROM santri WHERE id = ?`,
    [input.santriId]
  )
  if (!student) {
    throw new Error(`Santri dengan ID "${input.santriId}" tidak ditemukan.`)
  }
  if (student.status_global !== 'aktif') {
    throw new Error(`Santri tidak aktif (status: ${student.status_global}).`)
  }

  assertSantriBillable(student.asrama,student.nama_lengkap)
  const extKey=identity.key
  const plan=financeWritePlan()
  const executionPromise = (async (): Promise<LoketPaymentReceipt> => {
    // 1. Validasi setiap item
    const obligationOrderItems: Array<{
      obligationId: string
      itemType: FinanceItemType
      amount: number
    }> = []

    let topupCashAmount = 0

    for (const it of input.items) {
      const amt = rupiah(it.amount)
      if (amt <= 0) {
        throw new Error(`Nominal item "${it.itemType}" harus lebih besar dari Rp0.`)
      }

      if (it.itemType === 'UANG_JAJAN') {
        topupCashAmount += amt
      } else if (it.obligationId) {
        const ob = await queryOne<{
          id: string
          santri_id: string
          item_type: string
          period: string
          amount_expected: number
          amount_exempted: number
          amount_paid: number
          status: string
          installment_rule: string | null
        }>(
          `SELECT o.id, o.santri_id, o.item_type, o.period, o.amount_expected, o.amount_exempted,
                  o.amount_paid, o.status, t.installment_rule
           FROM finance_obligations o
           LEFT JOIN finance_tariffs t ON o.tariff_id = t.id
           WHERE o.id = ?`,
          [it.obligationId]
        )

        if (!ob) {
          throw new Error(`Tagihan dengan ID "${it.obligationId}" tidak ditemukan.`)
        }
        if (ob.santri_id !== input.santriId) {
          throw new Error(`Tagihan "${ob.item_type}" bukan milik santri ${student.nama_lengkap}.`)
        }
        if (ob.status === 'PAID') {
          throw new Error(`Tagihan "${ob.item_type}" periode ${ob.period} sudah lunas.`)
        }
        if (ob.status === 'EXEMPTED') {
          throw new Error(`Tagihan "${ob.item_type}" periode ${ob.period} telah dibebaskan.`)
        }

        const expected = ob.amount_expected - ob.amount_exempted
        const remaining = Math.max(0, expected - ob.amount_paid)

        if (amt > remaining) {
          throw new Error(
            `Nominal Rp${amt.toLocaleString('id-ID')} melebihi sisa tagihan ${ob.item_type} (Maksimal Rp${remaining.toLocaleString('id-ID')}).`
          )
        }

        const rule = ob.item_type === 'USPP'
          ? 'ALLOWED'
          : ob.item_type === 'SPP'
          ? 'DISALLOWED'
          : ((ob.installment_rule as 'ALLOWED' | 'DISALLOWED') || 'DISALLOWED')

        if (rule === 'DISALLOWED' && amt !== remaining) {
          throw new Error(
            `Tagihan ${ob.item_type} periode ${ob.period} tidak dapat dicicil parsial. Wajib lunas penuh sebesar Rp${remaining.toLocaleString('id-ID')}.`
          )
        }

        obligationOrderItems.push({
          obligationId: ob.id,
          itemType: ob.item_type as FinanceItemType,
          amount: amt,
        })
      } else {
        throw new Error(`Item ${it.itemType} tidak memiliki obligation ID.`)
      }
    }

    let paymentId: string | null = null
    let paymentGross = 0
    let paidTimestamp = now()

    // 2. Jika ada pembayaran tagihan kewajiban, buat Payment Order & catat pembayaran
    if (obligationOrderItems.length > 0) {
      const order = await createPaymentOrder({
        santriId: input.santriId,
        payerType: 'LOKET',
        items: obligationOrderItems,
        paymentMethod: 'CASH',
        feePayer: 'CUSTOMER',
        cooperativeAdminFee: 0,
        cashSessionId: activeSession.id,
      }, plan)

      // CATATAN AUDIT: Pembayaran tunai loket berstatus PAID (bukan SETTLED),
      // dicatat pada channel CASH, dan tidak pernah membuat gateway settlement items.
      const payment = await recordOrderPayment({
        orderId: order.id,
        channel: 'CASH',
        method: 'CASH',
        externalReference: extKey,
        cooperativeAdminFee: 0,
        cashSessionId: activeSession.id,
        receivedBy: userId,
      }, plan)

      paymentId = payment.id
      paymentGross = payment.gross_amount
      paidTimestamp = payment.paid_at
    }

    // 3. Jika ada setoran Uang Jajan, catat ke finance_wallet_ledger
    let walletBalanceAfter: number | null = null
    let topupLedgerId: string | null = null
    if (topupCashAmount > 0) {
      const before=await getStudentWalletBalance(input.santriId)
      const wallet=walletMutationStatements({santriId:input.santriId,direction:'IN',movementType:'TOPUP_CASH',amount:topupCashAmount,
        referenceId:identity.key,cashSessionId:activeSession.id,operatorId:userId,notes:input.notes||'Setoran tunai uang jajan di loket kasir'})
      plan.statements.push(...wallet.statements)
      walletBalanceAfter=before.balance+topupCashAmount
      topupLedgerId=wallet.id
    }

    const totalCashReceived = sumRupiah([paymentGross,topupCashAmount])

    // 4. Update cash-in sesi kas (live derived cache)
    plan.statements.push({sql:`UPDATE finance_cash_sessions SET total_cash_in=total_cash_in+?,expected_closing_balance=expected_closing_balance+?,updated_at=? WHERE id=?`,params:[totalCashReceived,totalCashReceived,now(),activeSession.id]})

    const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, '')
    const receiptNumber = paymentId
      ? `PAY-${datePrefix}-${paymentId.slice(-6).toUpperCase()}`
      : `DEP-${datePrefix}-${(topupLedgerId ?? generateId()).slice(-6).toUpperCase()}`

    const receiptItems: Array<{
      itemType: LoketItemType
      itemLabel: string
      amount: number
    }> = []

    if (topupCashAmount > 0) {
      receiptItems.push({
        itemType: 'UANG_JAJAN',
        itemLabel: 'Top-up Uang Jajan',
        amount: topupCashAmount,
      })
    }

    for (const it of obligationOrderItems) {
      receiptItems.push({
        itemType: it.itemType,
        itemLabel: FINANCE_ITEM_LABELS[it.itemType] ?? it.itemType,
        amount: it.amount,
      })
    }

    const receipt: LoketPaymentReceipt = {
      receiptNumber,
      type: 'PAYMENT_OR_DEPOSIT',
      santri: {
        id: student.id,
        nis: student.nis,
        namaLengkap: student.nama_lengkap,
        asrama: student.asrama,
        kamar: student.kamar,
      },
      grossAmount: totalCashReceived,
      timestamp: paidTimestamp,
      operatorName,
      sessionCode: activeSession.session_code,
      items: receiptItems,
      walletBalanceAfter,
    }
    // Satu notifikasi wali per setoran: "Pembayaran Diterima" bila ada tagihan, "Uang Jajan Masuk" bila murni top-up.
    const notices = await financeNotices(() => paymentId
      ? paymentReceivedNotices({ paymentId, santriId: student.id, namaSantri: student.nama_lengkap, nominal: totalCashReceived,
          metode: 'Tunai di Loket', waktu: paidTimestamp, walletOnly: false })
      : topupLedgerId
        ? cashTopupNotices({ ledgerId: topupLedgerId, santriId: student.id, namaSantri: student.nama_lengkap,
            nominal: topupCashAmount, saldoSetelah: walletBalanceAfter })
        : [])
    try { await batch([operationStatement(identity,receipt,{santriId:input.santriId,amount:totalCashReceived,cashSessionId:activeSession.id,expectedWalletBalance:topupCashAmount>0 ? walletBalanceAfter!-topupCashAmount : undefined}),...plan.statements,...notices]) }
    catch(error) { const committed=await operationReplay<LoketPaymentReceipt>(identity); if(committed)return committed; throw error }
    if (notices.length) await kickNotificationDispatch(outboxIdsOf(notices))
    return receipt
  })()

  return executionPromise

}

// â”€â”€â”€ RIWAYAT TRANSAKSI SESI INI & SESI SEBELUMNYA â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

/**
 * Mengambil histori seluruh transaksi (penarikan, pembayaran, setoran) yang terjadi dalam sesi kas ini.
 */
export async function getLoketCurrentSessionTransactions(
  sessionId: string
): Promise<LoketSessionTransactionItem[]> {
  const {userId,roles}=await authorizeLoketOperator()
  const owner=await queryOne<{operator_id:string}>('SELECT operator_id FROM finance_cash_sessions WHERE id=?',[sessionId])
  if(!owner || (owner.operator_id!==userId && !roles.some(r=>['admin','bendahara','admin_koperasi','pimpinan'].includes(r))))throw new Error('FORBIDDEN')

  // 1. Ambil penarikan dari finance_wallet_ledger
  const withdrawals = await query<{
    id: string
    movement_type: string
    amount: number
    santri_nama: string
    santri_nis: string
    reference_id: string | null
    created_at: string
    operator_name: string | null
  }>(
    `SELECT l.id, l.movement_type, l.amount, s.nama_lengkap AS santri_nama, s.nis AS santri_nis,
            l.reference_id, l.created_at, u.full_name AS operator_name
     FROM finance_wallet_ledger l
     JOIN santri s ON s.id = l.santri_id
     LEFT JOIN users u ON u.id = l.operator_id
     WHERE l.cash_session_id = ?
     ORDER BY l.created_at DESC`,
    [sessionId]
  )

  // 2. Ambil pembayaran dari finance_payments
  const payments = await query<{
    id: string
    payment_number: string
    gross_amount: number
    santri_nama: string
    santri_nis: string
    paid_at: string
    operator_name: string | null
  }>(
    `SELECT p.id, p.payment_number, p.gross_amount, s.nama_lengkap AS santri_nama, s.nis AS santri_nis,
            p.paid_at, u.full_name AS operator_name
     FROM finance_payments p
     JOIN santri s ON s.id = p.santri_id
     LEFT JOIN users u ON u.id = p.received_by
     WHERE p.cash_session_id = ? AND p.channel = 'CASH'
     ORDER BY p.paid_at DESC`,
    [sessionId]
  )

  const items: LoketSessionTransactionItem[] = []

  for (const w of withdrawals) {
    const isTopup = w.movement_type === 'TOPUP_CASH'
    items.push({
      id: w.id,
      type: isTopup ? 'TOPUP_CASH' : 'WITHDRAWAL',
      typeLabel: isTopup ? 'Setoran Uang Jajan' : 'Penarikan Uang Jajan',
      amount: w.amount,
      santriNama: w.santri_nama,
      santriNis: w.santri_nis,
      referenceId: w.reference_id,
      createdAt: w.created_at,
      operatorName: w.operator_name,
    })
  }

  for (const p of payments) {
    items.push({
      id: p.id,
      type: 'PAYMENT',
      typeLabel: 'Pembayaran Tagihan',
      amount: p.gross_amount,
      santriNama: p.santri_nama,
      santriNis: p.santri_nis,
      referenceId: p.payment_number,
      createdAt: p.paid_at,
      operatorName: p.operator_name,
    })
  }

  // 3. Mutasi kas bank ↔ tunai (bukan transaksi santri)
  for (const t of await listCashTransfersForSession(sessionId)) {
    if (t.status !== 'POSTED') continue
    items.push({
      id: t.id,
      type: t.direction,
      typeLabel: CASH_TRANSFER_LABEL[t.direction],
      amount: t.amount,
      santriNama: `Kas Bank · ${t.handled_by_name}`,
      santriNis: '',
      referenceId: t.transfer_number,
      createdAt: t.created_at,
      operatorName: t.operator_name,
    })
  }

  // Sort by date DESC
  items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

  return items
}

/**
 * Mengambil riwayat sesi-sesi kas sebelumnya.
 */
export async function getPastCashSessions(options?: {
  page?: number
  pageSize?: number
}): Promise<{ items: FinanceCashSession[]; total: number }> {
  const {userId,roles}=await authorizeLoketOperator()
  return getCashSessionHistory({...options,operatorId:roles.some(r=>['admin','bendahara','admin_koperasi','pimpinan'].includes(r))?undefined:userId})
}

// ─── MUTASI KAS BANK ↔ TUNAI ──────────────────────────────────────────────
// Server action mengembalikan {success,error} agar pesan validasi tetap terbaca di produksi.

type LoketResult<T = undefined> = { success: true; data?: T } | { success: false; error: string }

function loketFail(error: unknown): { success: false; error: string } {
  const message = error instanceof Error ? error.message : 'Terjadi kesalahan.'
  return { success: false, error: message.replace(/^(FORBIDDEN|UNAUTHORIZED):\s*/, '') }
}

export async function listLoketCashTransfersAction(sessionId: string): Promise<LoketResult<CashTransferRow[]>> {
  try {
    const { userId, roles } = await authorizeLoketOperator()
    const owner = await queryOne<{ operator_id: string }>('SELECT operator_id FROM finance_cash_sessions WHERE id = ?', [sessionId])
    if (!owner || (owner.operator_id !== userId && !roles.some(r => ['admin', 'bendahara', 'admin_koperasi', 'pimpinan'].includes(r)))) {
      throw new Error('FORBIDDEN: Sesi kas bukan milik Anda.')
    }
    return { success: true, data: await listCashTransfersForSession(sessionId) }
  } catch (error) { return loketFail(error) }
}

export async function recordLoketCashTransferAction(formData: FormData): Promise<LoketResult<{ transferNumber: string }>> {
  try {
    const { userId } = await authorizeLoketOperator(true)
    const file = formData.get('bukti')
    if (!(file instanceof File) || file.size === 0) throw new Error('Foto bukti (struk/slip bank) wajib diunggah.')
    if (file.size > CASH_TRANSFER_PROOF_MAX_BYTES) throw new Error('Ukuran foto bukti maksimal 3 MB.')
    const result = await recordCashTransfer(userId, {
      idempotencyKey: String(formData.get('idempotencyKey') || ''),
      direction: String(formData.get('direction') || '') as CashTransferDirection,
      amount: Number(formData.get('amount')),
      accountId: String(formData.get('accountId') || ''),
      handledByName: String(formData.get('handledByName') || ''),
      bankTransactedAt: String(formData.get('bankTransactedAt') || ''),
      bankReference: String(formData.get('bankReference') || ''),
      notes: String(formData.get('notes') || ''),
      proofBytes: new Uint8Array(await file.arrayBuffer()),
      proofMimeType: file.type,
    })
    return { success: true, data: { transferNumber: result.transferNumber } }
  } catch (error) { return loketFail(error) }
}

export async function voidLoketCashTransferAction(input: { id: string; reason: string }): Promise<LoketResult> {
  try {
    const { userId, roles } = await authorizeLoketOperator(true)
    await voidCashTransfer({ userId, roles }, input)
    return { success: true }
  } catch (error) { return loketFail(error) }
}
