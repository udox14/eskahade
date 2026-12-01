'use client'

import { useState, useMemo, useRef, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  Wallet,
  Copy,
  Check,
  CheckCircle2,
  Clock,
  ArrowRight,
  AlertCircle,
  Building2,
} from 'lucide-react'
import { ClockCounterClockwise, CaretRight } from '@phosphor-icons/react'
import type {
  PortalStudentBillingData,
  PortalCheckoutResponse,
} from '@/lib/portal/finance'
import { createPortalCheckoutAction, selectPortalAdvancePeriodAction } from './actions'
import { SelectPicker } from '@/components/ui/select-picker'
import {
  formatPortalMonthYearWib,
  formatPortalPeriodYm,
  formatPortalTimeWib,
  formatThousands,
  parseRupiahDigits,
} from '@/lib/portal/format'
import { BottomSheet } from '../../_components/bottom-sheet'
import { CountUpRupiah } from '../../_components/count-up'
import { TransferSheet, TransferStatusCard, visibleTransfers, isTransferOpen } from './_transfer-panel'
import type { PortalTransferSummary } from '@/lib/portal/finance'

function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return 'Rp0'
  return `Rp${Math.round(amount).toLocaleString('id-ID')}`
}

function formatExpiryShort(isoString: string): string {
  const t = formatPortalTimeWib(isoString)
  return t !== '-' ? `Batas ${t}` : 'Batas pembayaran aktif'
}

function formatPaymentMethodLabel(method: string | null): string {
  if (method === 'BRI_VA') return 'Virtual Account BRI (BRIVA)'
  return method || 'Virtual Account BRI'
}

function cleanPeriodLabel(periodLabel: string): string {
  return periodLabel.replace(/^Bulan\s+/i, '').trim()
}

function cleanItemLabel(label: string): string {
  return label.replace(/\s*\(rutin\)/i, '').replace(/\s+rutin/i, '').trim()
}

interface TagihanClientProps {
  billingData: PortalStudentBillingData
}

export function TagihanClient({ billingData: initialBillingData }: TagihanClientProps) {
  const [billingOverride, setBillingOverride] = useState<PortalStudentBillingData | null>(null)
  const billingData = billingOverride ?? initialBillingData
  const [selectedAdvancePeriod, setSelectedAdvancePeriod] = useState('')
  const [loadingAdvance, setLoadingAdvance] = useState(false)
  const router = useRouter()
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    // Default kosong agar orang tua secara sadar memilih tagihan yang ingin dibayar,
    // atau menggunakan tombol 'Pilih Semua' untuk mencentang seluruh tagihan sekaligus.
    return new Set<string>()
  })

  // USPP (Cicilan)
  const [usppAmount, setUsppAmount] = useState<number>(
    billingData.obligations.uspp ? billingData.obligations.uspp.remaining : 0
  )
  const [isUsppSelected, setIsUsppSelected] = useState<boolean>(false)

  // Top-Up Uang Jajan
  const [isTopUpSelected, setIsTopUpSelected] = useState<boolean>(false)
  const [topUpAmount, setTopUpAmount] = useState<number>(0)

  // Checkout state
  const [isCheckingOut, setIsCheckingOut] = useState<boolean>(false)
  const channels = billingData.paymentChannels
  const availableMethods = [
    ...(channels.transfer.available ? ['MANUAL_TRANSFER' as const] : []),
    ...(channels.briva.available ? ['BRI_VA' as const] : []),
  ]
  const [chosenMethod, setChosenMethod] = useState<'BRI_VA' | 'MANUAL_TRANSFER' | null>(null)
  const paymentMethod = chosenMethod && availableMethods.includes(chosenMethod) ? chosenMethod : availableMethods[0] ?? null
  const [accountId, setAccountId] = useState<string | null>(null)
  const destinationAccountId = accountId && channels.transfer.accounts.some(a => a.id === accountId) ? accountId : channels.transfer.accounts[0]?.id ?? null
  const [feeMode, setFeeMode] = useState<'ADD' | 'DEDUCT'>('ADD')
  const [transferSheet, setTransferSheet] = useState<PortalTransferSummary | null>(null)
  const openTransfers = visibleTransfers(billingData.transfers || [])
  const transferInReview = (billingData.transfers || []).some(t => isTransferOpen(t) && t.status !== 'MENUNGGU_BUKTI')
  const [checkoutResult, setCheckoutResult] = useState<PortalCheckoutResponse | null>(null)
  const [isReviewOpen, setIsReviewOpen] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false)
  const [copied, setCopied] = useState<boolean>(false)

  // Daftar seluruh kewajiban standar yang aktif (past, current, annual)
  // Select-all applies only to current/past bills; advance payment requires explicit selection.
  const activeObligations = useMemo(() => {
    return [
      ...billingData.obligations.past,
      ...billingData.obligations.current,
      ...billingData.obligations.annual.filter(o=>o.periodType !== 'UPCOMING'),
    ]
  }, [billingData.obligations])

  const toggleSelect = (id: string) => {
    const next = new Set(selectedIds)
    if (next.has(id)) {
      next.delete(id)
    } else {
      next.add(id)
    }
    setSelectedIds(next)
  }

  const selectAllActive = () => {
    const allSelected = activeObligations.every(ob => selectedIds.has(ob.id))
    const next = new Set(selectedIds)
    if (allSelected) {
      next.clear()
    } else {
      activeObligations.forEach(ob => next.add(ob.id))
    }
    setSelectedIds(next)
  }

  // Hitung subtotal & total
  const selectedItemsSummary = useMemo(() => {
    const items: Array<{
      obligationId?: string | null
      itemType: string
      period?: string | null
      label: string
      periodLabel: string
      amount: number
    }> = []

    for (const ob of [...activeObligations,...billingData.obligations.upcoming]) {
      if (selectedIds.has(ob.id)) {
        items.push({
          obligationId: ob.id,
          itemType: ob.itemType,
          period: ob.period,
          label: ob.itemLabel,
          periodLabel: ob.periodLabel,
          amount: ob.remaining,
        })
      }
    }

    if (isUsppSelected && billingData.obligations.uspp && usppAmount > 0) {
      items.push({
        obligationId: billingData.obligations.uspp.id,
        itemType: 'USPP',
        label: 'Cicilan USPP / Uang Bangunan',
        periodLabel: 'Sekali Masuk',
        amount: Math.min(usppAmount, billingData.obligations.uspp.remaining),
      })
    }

    if (isTopUpSelected && topUpAmount > 0) {
      items.push({
        obligationId: null,
        itemType: 'UANG_JAJAN',
        label: 'Top-Up Uang Jajan (Dana Titipan)',
        periodLabel: 'Dompet Santri',
        amount: topUpAmount,
      })
    }

    const grossAmount = items.reduce((sum, it) => sum + it.amount, 0)
    const isTransfer = paymentMethod === 'MANUAL_TRANSFER'
    const cooperativeFee = isTransfer ? channels.transfer.fee : paymentMethod === 'BRI_VA' ? channels.briva.fee : 0
    // DEDUCT: the fee comes out of one flexible item (Uang Jajan / cicilan) larger than the fee.
    const canDeduct = isTransfer && channels.transfer.feeDeductEnabled && cooperativeFee > 0 &&
      items.some(it => (it.itemType === 'UANG_JAJAN' || it.itemType === 'USPP') && it.amount > cooperativeFee)
    const deducting = canDeduct && feeMode === 'DEDUCT'
    const totalCharged = grossAmount > 0 ? (deducting ? grossAmount : grossAmount + cooperativeFee) : 0
    const credited = deducting ? grossAmount - cooperativeFee : grossAmount

    return {
      items,
      count: items.length,
      grossAmount,
      cooperativeFee,
      totalCharged,
      credited,
      canDeduct,
      deducting,
      isTransfer,
    }
  }, [
    activeObligations,
    billingData.obligations.upcoming,
    selectedIds,
    isUsppSelected,
    usppAmount,
    billingData.obligations.uspp,
    isTopUpSelected,
    topUpAmount,
    paymentMethod,
    channels.transfer.fee,
    channels.transfer.feeDeductEnabled,
    channels.briva.fee,
    feeMode,
  ])

  const handleCopyVa = (vaText: string) => {
    navigator.clipboard.writeText(vaText).then(() => {
      setCopied(true)
      toast.success('Nomor Virtual Account disalin!')
      setTimeout(() => setCopied(false), 2000)
    }).catch(() => {
      toast.error('Gagal menyalin. Silakan salin manual.')
    })
  }

  const handleProceedCheckout = async () => {
    if (loadingAdvance) return
    if (selectedItemsSummary.count === 0) {
      toast.error('Pilih minimal satu tagihan untuk melanjutkan.')
      return
    }

    setIsCheckingOut(true)
    try {
      const payloadItems = selectedItemsSummary.items.map(it => ({
        obligationId: it.obligationId || null,
        itemType: it.itemType,
        period: it.period || null,
        amount: it.amount,
      }))

      if (!paymentMethod) {
        toast.error('Belum ada cara pembayaran online yang tersedia.')
        return
      }
      const res = await createPortalCheckoutAction({
        santriId: billingData.santri.id,
        paymentMethod,
        feeMode: selectedItemsSummary.deducting ? 'DEDUCT' : 'ADD',
        destinationAccountId: paymentMethod === 'MANUAL_TRANSFER' ? destinationAccountId || undefined : undefined,
        items: payloadItems,
      })

      if ('error' in res) {
        toast.error(res.error)
        return
      }

      setBillingOverride(null)
      setIsReviewOpen(false)
      if (paymentMethod === 'MANUAL_TRANSFER') {
        setTransferSheet(res.checkout.transfer || null)
      } else {
        setCheckoutResult(res)
        setIsModalOpen(true)
      }
      setSelectedIds(new Set())
      setIsUsppSelected(false)
      setIsTopUpSelected(false)
      setTopUpAmount(0)
      router.refresh()
    } catch {
      toast.error('Terjadi kesalahan koneksi saat memproses checkout.')
    } finally {
      setIsCheckingOut(false)
    }
  }

  const pastObligations = billingData.obligations.past
  const currentObligations = billingData.obligations.current
  const annualObligations = billingData.obligations.annual.filter(o=>o.periodType !== 'UPCOMING')

  const currentPeriodTitle = useMemo(() => {
    if (currentObligations.length > 0 && currentObligations[0].periodLabel) {
      return cleanPeriodLabel(currentObligations[0].periodLabel)
    }
    return formatPortalMonthYearWib(new Date().toISOString())
  }, [currentObligations])

  const advancePeriodOptions = useMemo(
    () => [
      { value: '', label: 'Bayar sampai bulan…' },
      ...(billingData.advancePeriods ?? []).map(p => ({
        value: p,
        label: formatPortalPeriodYm(p),
      })),
    ],
    [billingData.advancePeriods]
  )

  const uniqueCodeMax = channels.transfer.uniqueCodeMax ?? 999

  const allActiveSelected =
    activeObligations.length > 0 && activeObligations.every(it => selectedIds.has(it.id))

  const isSelectionActive = selectedItemsSummary.count > 0

  // Bar "Tinjau pembayaran": tetap tampil sebentar saat pilihan dikosongkan agar bisa animasi keluar.
  const [barMounted, setBarMounted] = useState(false)
  const lastSelectionRef = useRef({ count: 0, grossAmount: 0 })
  if (selectedItemsSummary.count > 0) {
    lastSelectionRef.current = { count: selectedItemsSummary.count, grossAmount: selectedItemsSummary.grossAmount }
  }
  if (selectedItemsSummary.count > 0 && !barMounted) setBarMounted(true)
  useEffect(() => {
    if (selectedItemsSummary.count > 0) return
    const t = setTimeout(() => setBarMounted(false), 200)
    return () => clearTimeout(t)
  }, [selectedItemsSummary.count])

  if (billingData.isNonBillable) {
    return (
      <div className="rounded-[22px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center space-y-2 shadow-2xs">
        <p className="text-base font-bold text-slate-900 dark:text-slate-100">
          Bebas Tagihan Pesantren
        </p>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          Santri asrama {billingData.santri.asrama} merupakan penduduk setempat sehingga tidak dikenai kewajiban tagihan pesantren maupun layanan uang jajan koperasi.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* 1. TOP FEATURE SURFACE: HERO TOTAL / STATUS PEMILIHAN + BLENDED RIWAYAT BUTTON */}
      <div className="portal-rise rounded-[22px] bg-[#064e3b] text-white shadow-[0_8px_24px_rgba(6,78,59,0.16)] overflow-hidden">
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-[#bef264]">
              Total Belum Dibayar
            </span>
            {activeObligations.length > 0 && (
              <button
                type="button"
                onClick={selectAllActive}
                className="text-xs font-bold text-white/95 hover:text-white bg-white/15 hover:bg-white/20 px-3 py-1.5 rounded-lg transition active:scale-95 cursor-pointer"
              >
                {allActiveSelected ? 'Batal Semua' : 'Pilih Semua'}
              </button>
            )}
          </div>

          <div className="space-y-2.5">
            <p className="text-3xl font-black font-mono tracking-tight text-white">
              <CountUpRupiah value={billingData.obligations.totalRemaining} />
            </p>

            {billingData.obligations.totalRemaining > 0 ? (
              <div className="space-y-1.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-[#bef264] transition-[width] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)]"
                    style={{
                      width: `${Math.min(100, Math.round((selectedItemsSummary.grossAmount / billingData.obligations.totalRemaining) * 100))}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between gap-3 text-xs font-medium">
                  {isSelectionActive ? (
                    <>
                      <span className="text-emerald-100/80">
                        {selectedItemsSummary.count} item dipilih untuk dibayar
                      </span>
                      <span className="font-mono font-bold text-[#bef264]">
                        {formatRupiah(selectedItemsSummary.grossAmount)}
                      </span>
                    </>
                  ) : (
                    <span className="text-emerald-100/80">
                      {`${activeObligations.length} tagihan${pastObligations.length > 0 ? ` • ${pastObligations.length} tunggakan` : ''} • pilih untuk membayar`}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <p className="text-xs font-medium text-emerald-100/80">
                {billingData.obligations.uspp && billingData.obligations.uspp.remaining > 0
                  ? 'Tagihan rutin sudah lunas'
                  : 'Alhamdulillah, seluruh tagihan telah lunas'}
              </p>
            )}

            {billingData.obligations.uspp && billingData.obligations.uspp.remaining > 0 && (
              <div className="pt-2 mt-0.5 border-t border-white/15 flex items-center justify-between text-xs">
                <div className="flex items-center gap-1.5 text-emerald-100 font-medium">
                  <Building2 className="w-3.5 h-3.5 text-[#bef264]" />
                  <span>Sisa USPP (Uang Bangunan):</span>
                </div>
                <span className="font-mono font-bold text-white tracking-tight">
                  {formatRupiah(billingData.obligations.uspp.remaining)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Tautan Riwayat & Kuitansi: Nge-blend di bawah hero tanpa subtitle */}
        <Link
          href="/portal-ortu/riwayat"
          className="flex items-center justify-between px-5 py-3 bg-[#043d2e] hover:bg-[#033226] border-t border-emerald-800/60 text-xs font-semibold text-emerald-100 hover:text-white transition active:bg-[#03291f]"
        >
          <div className="flex items-center gap-2">
            <ClockCounterClockwise className="w-4 h-4 text-[#bef264]" weight="bold" />
            <span>Riwayat Pembayaran & Kuitansi</span>
          </div>
          <CaretRight className="w-4 h-4 text-emerald-300" />
        </Link>
      </div>

      {billingData.billingWarnings?.map(w=><p key={w} role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{w}</p>)}

      {openTransfers.map(transfer => (
        <TransferStatusCard key={transfer.submissionId} transfer={transfer} onOpen={() => setTransferSheet(transfer)} />
      ))}

      {/* 2. SPLIT CARD: MENUNGGU PEMBAYARAN VA (NOMOR VA TIDAK BOLEH WRAPPED, CORNER BADGE SUDUT KANAN ATAS) */}
      {billingData.pendingOrders.length > 0 && (() => {
        const po = billingData.pendingOrders[0]
        const expiryLabel = formatExpiryShort(po.expiresAt)
        const vaNumber = billingData.fixedVa?.vaNumber || 'Nomor VA belum tersedia'
        const bankLabel = billingData.fixedVa?.bankCode
          ? `Virtual Account ${billingData.fixedVa.bankCode}`
          : formatPaymentMethodLabel(po.paymentMethod)

        return (
          <div className="rounded-[18px] border border-amber-200/90 dark:border-amber-900/60 overflow-hidden shadow-2xs relative">
            {/* Corner Ribbon Flush Sudut Kanan Atas */}
            <div className="absolute top-0 right-0 bg-amber-600 text-white font-bold text-[11px] px-3.5 py-1.5 rounded-bl-xl tracking-tight shadow-xs z-10">
              Menunggu Bayar
            </div>

            <div className="bg-amber-50/90 dark:bg-amber-950/40 p-4 space-y-2">
              <div className="pr-28">
                <div className="flex items-center gap-1.5 text-xs text-amber-900 dark:text-amber-300 font-bold">
                  <span>{bankLabel}</span>
                  <span>·</span>
                  <span className="text-slate-500 dark:text-slate-400 font-normal">{expiryLabel}</span>
                </div>
              </div>

              <div>
                <p className="text-xl sm:text-2xl font-black font-mono tracking-wider text-slate-950 dark:text-slate-100 whitespace-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-0.5">
                  {vaNumber}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
                  Total transfer tepat: <strong className="font-mono text-slate-900 dark:text-slate-100">{formatRupiah(po.totalCharged)}</strong> (termasuk biaya admin)
                </p>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border-t border-amber-200/80 dark:border-amber-900/60 px-4 py-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleCopyVa(vaNumber)}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition shadow-xs active:scale-95 cursor-pointer ${
                  copied
                    ? 'bg-emerald-700 text-white'
                    : 'bg-amber-600 hover:bg-amber-700 text-white'
                }`}
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>Nomor VA Tersalin!</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Nomor VA</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCheckoutResult({
                    success: true,
                    order: {
                      id: po.id,
                      orderNumber: po.orderNumber,
                      grossAmount: po.grossAmount,
                      cooperativeAdminFee: po.cooperativeAdminFee,
                      totalCharged: po.totalCharged,
                      paymentMethod: po.paymentMethod,
                      expiresAt: po.expiresAt,
                      fixedVaNumber: billingData.fixedVa?.vaNumber || null,
                    },
                    checkout: {
                      vaNumber: billingData.fixedVa?.vaNumber || null,
                      instructions: [
                        'Selesaikan pembayaran sebelum batas waktu berakhir.',
                        'Transfer sesuai nominal yang tertera agar terverifikasi otomatis.',
                      ],
                    },
                  })
                  setIsModalOpen(true)
                }}
                className="rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 px-3.5 py-2 text-xs font-semibold active:scale-95 transition shrink-0 cursor-pointer"
              >
                Petunjuk
              </button>
            </div>
          </div>
        )
      })()}

      {/* 3. GROUP 1: TUNGGAKAN (Pure Red, judul simpel 'Tunggakan', item bersih 2 baris tanpa 'tunggakan periode sebelumnya') */}
      {pastObligations.length > 0 && (
        <div className="portal-rise portal-rise-1 space-y-2 pt-1">
          <div className="flex items-center justify-between pb-0.5">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-500 shrink-0" />
              <h2 className="text-base sm:text-lg font-bold text-red-700 dark:text-red-400">
                Tunggakan
              </h2>
            </div>
            <span className="text-xs font-bold text-red-700 dark:text-red-400 font-mono">
              {pastObligations.length} Tagihan
            </span>
          </div>

          <div className="divide-y divide-red-100/90 dark:divide-red-950/60 rounded-[18px] bg-red-50/70 dark:bg-red-950/30 border border-red-200/90 dark:border-red-900/50 p-2 shadow-2xs">
            {pastObligations.map(ob => {
              const isChecked = selectedIds.has(ob.id)
              const periodText = cleanPeriodLabel(ob.periodLabel)
              return (
                <label
                  key={ob.id}
                  className={`flex min-h-[58px] cursor-pointer items-center justify-between py-2.5 px-3 rounded-xl transition ${
                    isChecked ? 'bg-red-100/50 dark:bg-red-900/40' : 'hover:bg-red-100/20 dark:hover:bg-red-900/20'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 pr-3">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelect(ob.id)}
                      className="mt-1 h-5 w-5 rounded-md border-red-300 dark:border-red-700 text-red-600 focus:ring-red-500 cursor-pointer shrink-0 accent-red-600"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                        {cleanItemLabel(ob.itemLabel)}
                      </p>
                      <p className="text-xs text-red-900 dark:text-red-300 font-medium mt-0.5 leading-snug">
                        {ob.providerName ? `${ob.providerName} · ${periodText}` : periodText}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-black text-red-950 dark:text-red-200 font-mono">
                      {formatRupiah(ob.remaining)}
                    </p>
                    <span className="text-[10px] font-bold text-red-700 dark:text-red-400">Belum dibayar</span>
                  </div>
                </label>
              )
            })}
          </div>
        </div>
      )}

      {/* 4. GROUP 2: TAGIHAN BULAN INI (Judul besar, di bawahnya [Bulan] [Tahun], item bersih tanpa bulan/tahun & tanpa 'rutin') */}
      <div className="space-y-2 pt-1">
        <div className="pb-0.5">
          <h2 className="text-base sm:text-lg font-bold text-slate-950 dark:text-slate-100">
            Tagihan Bulan Ini
          </h2>
          <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-400 mt-0.5">
            {currentPeriodTitle}
          </p>
        </div>

        {currentObligations.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-600 dark:text-slate-400 bg-white dark:bg-slate-900 rounded-[18px] border border-slate-200/80 dark:border-slate-800">
            Alhamdulillah, seluruh tagihan bulan ini sudah lunas.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-[18px] border border-slate-200/80 dark:border-slate-800 px-2 shadow-2xs">
            {currentObligations.map(ob => {
              const isChecked = selectedIds.has(ob.id)
              return (
                <label
                  key={ob.id}
                  className={`flex min-h-[52px] cursor-pointer items-center justify-between py-3 px-3 rounded-xl transition ${
                    isChecked ? 'bg-emerald-50/50 dark:bg-emerald-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 pr-3">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelect(ob.id)}
                      className="h-5 w-5 rounded-md border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0 accent-emerald-600"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                        {cleanItemLabel(ob.itemLabel)}
                      </p>
                      {ob.providerName && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          {ob.providerName}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono">
                      {formatRupiah(ob.remaining)}
                    </p>
                  </div>
                </label>
              )
            })}
          </div>
        )}
      </div>

      {/* 6. TAGIHAN TAHUNAN (JIKA ADA) */}
      {annualObligations.length > 0 && (
        <div className="portal-rise portal-rise-2 space-y-2 pt-1">
          <div className="pb-0.5">
            <h2 className="text-base sm:text-lg font-bold text-slate-950 dark:text-slate-100">
              Tagihan Tahunan
            </h2>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-[18px] border border-slate-200/80 dark:border-slate-800 px-2 shadow-2xs">
            {annualObligations.map(ob => {
              const isChecked = selectedIds.has(ob.id)
              const periodText = cleanPeriodLabel(ob.periodLabel)
              return (
                <label
                  key={ob.id}
                  className={`flex min-h-[54px] cursor-pointer items-center justify-between py-3 px-3 rounded-xl transition ${
                    isChecked ? 'bg-slate-100/60 dark:bg-slate-800/60' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 pr-3">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelect(ob.id)}
                      className="mt-0.5 h-5 w-5 rounded-md border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0 accent-emerald-600"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">{cleanItemLabel(ob.itemLabel)}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{periodText}</p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-slate-100 font-mono">{formatRupiah(ob.remaining)}</p>
                  </div>
                </label>
              )
            })}
          </div>
        </div>
      )}

      {/* PEMBAYARAN LAINNYA */}
      <div className="pt-2 pb-0.5">
        <h2 className="text-base sm:text-lg font-bold text-slate-950 dark:text-slate-100">Pembayaran Lainnya</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Di luar tagihan rutin</p>
      </div>

      <details className="group space-y-2">
        <summary className="flex cursor-pointer list-none items-center justify-between rounded-[18px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3.5 shadow-2xs [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-slate-100">Bayar periode mendatang</p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Bayar SPP di muka untuk bulan-bulan berikutnya</p>
          </div>
          <CaretRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-90" weight="bold" />
        </summary>

        <div className="portal-rise space-y-3 pt-2">
          <SelectPicker
            value={selectedAdvancePeriod}
            options={advancePeriodOptions}
            disabled={loadingAdvance}
            align="left"
            className="w-full"
            menuClassName="w-full"
            ariaLabel="Pilih periode pembayaran di muka"
            onChange={async period => {
              setSelectedAdvancePeriod(period)
              if (!period) return
              setLoadingAdvance(true)
              try {
                const result = await selectPortalAdvancePeriodAction(period)
                setBillingOverride(result.data)
              } catch {
                toast.error('Tagihan periode mendatang belum dapat dimuat. Hubungi bagian keuangan.')
              } finally {
                setLoadingAdvance(false)
              }
            }}
          />
          {loadingAdvance && <p className="text-xs text-slate-500">Memuat tagihan…</p>}

          {billingData.obligations.upcoming.length > 0 && (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-[18px] border border-slate-200/80 dark:border-slate-800 px-2 shadow-2xs">
              {billingData.obligations.upcoming.map(ob => {
                const isChecked = selectedIds.has(ob.id)
                return (
                  <label
                    key={ob.id}
                    className={`flex min-h-[52px] cursor-pointer items-center justify-between py-3 px-3 rounded-xl transition ${
                      isChecked ? 'bg-emerald-50/50 dark:bg-emerald-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 pr-3">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelect(ob.id)}
                        className="h-5 w-5 rounded-md border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0 accent-emerald-600"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                          {cleanItemLabel(ob.itemLabel)}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          {cleanPeriodLabel(ob.periodLabel || '')}
                        </p>
                      </div>
                    </div>
                    <p className="shrink-0 text-sm font-bold text-slate-900 dark:text-slate-100 font-mono">
                      {formatRupiah(ob.remaining)}
                    </p>
                  </label>
                )
              })}
            </div>
          )}
        </div>
      </details>

      {/* 5. USPP (UANG BANGUNAN) */}
      {billingData.obligations.uspp && (
        <div>
          <div className="bg-white dark:bg-slate-900 rounded-[18px] border border-slate-200/80 dark:border-slate-800 p-2 space-y-3 shadow-2xs">
            <label className="flex min-h-[52px] cursor-pointer items-center justify-between px-3">
              <div className="flex items-center gap-3 min-w-0 pr-2">
                <input
                  type="checkbox"
                  checked={isUsppSelected}
                  onChange={e => setIsUsppSelected(e.target.checked)}
                  className="h-5 w-5 rounded-md border-slate-300 dark:border-slate-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer shrink-0 accent-emerald-600"
                />
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                    USPP (Uang Bangunan)
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    Sisa {formatRupiah(billingData.obligations.uspp.remaining)}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                {isUsppSelected ? 'Dipilih' : 'Tambah'}
              </span>
            </label>

            {isUsppSelected && (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/80 p-3 space-y-2.5 border border-slate-100 dark:border-slate-700">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Nominal Cicilan yang Ingin Dibayar:
                  </label>
                  <button
                    type="button"
                    onClick={() => setUsppAmount(billingData.obligations.uspp!.remaining)}
                    className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 cursor-pointer"
                  >
                    Lunas Penuh ({formatRupiah(billingData.obligations.uspp!.remaining)})
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  {[200000, 500000, 1000000].map(val => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setUsppAmount(Math.min(val, billingData.obligations.uspp!.remaining))}
                      className={`py-1.5 text-xs font-bold font-mono rounded-lg border transition cursor-pointer active:scale-95 ${
                        usppAmount === val
                          ? 'bg-emerald-800 text-white border-emerald-800 dark:bg-emerald-600 dark:border-emerald-500'
                          : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      {formatRupiah(val)}
                    </button>
                  ))}
                </div>

                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 dark:text-slate-500 font-mono">Rp</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={formatThousands(usppAmount)}
                    onChange={e => {
                      const val = parseRupiahDigits(e.target.value)
                      setUsppAmount(Math.min(val, billingData.obligations.uspp!.remaining))
                    }}
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono font-bold tabular-nums border border-slate-300 dark:border-slate-700 rounded-xl focus:outline-hidden focus:border-emerald-600 dark:focus:border-emerald-500 text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-900"
                    placeholder="Nominal cicilan"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ISI UANG JAJAN */}
      <div className="rounded-[18px] border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3.5 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
              <Wallet className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">Isi Uang Jajan</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">Titipan jajan santri</p>
            </div>
          </div>
          {topUpAmount > 0 && (
            <button
              type="button"
              onClick={() => {
                setTopUpAmount(0)
                setIsTopUpSelected(false)
              }}
              className="shrink-0 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 transition cursor-pointer"
            >
              Hapus
            </button>
          )}
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {[50000, 100000, 200000, 500000].map(val => (
            <button
              key={val}
              type="button"
              onClick={() => {
                setTopUpAmount(val)
                setIsTopUpSelected(true)
              }}
              className={`py-1.5 text-xs font-bold rounded-lg border transition cursor-pointer active:scale-95 ${
                topUpAmount === val
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-500'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {val / 1000}rb
            </button>
          ))}
        </div>

        <div className="relative">
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400 dark:text-slate-500 font-mono">
            Rp
          </span>
          <input
            type="text"
            inputMode="numeric"
            value={formatThousands(topUpAmount)}
            onChange={e => {
              const val = parseRupiahDigits(e.target.value)
              setTopUpAmount(val)
              setIsTopUpSelected(val > 0)
            }}
            placeholder="Nominal lainnya"
            className="w-full pl-10 pr-4 py-2.5 text-sm font-mono font-bold tabular-nums border border-slate-300 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xs focus:border-emerald-600 dark:focus:border-emerald-500 focus:outline-hidden placeholder:font-sans placeholder:font-normal placeholder:text-slate-400 dark:placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* 7. Ringkasan pilihan sebelum langkah review */}
      {barMounted && (
        <div className={`fixed bottom-[calc(64px+var(--sab))] left-1/2 -translate-x-1/2 z-30 w-full max-w-md px-3 pb-2 lg:bottom-4 lg:left-[calc(50%+8rem)] lg:max-w-xl ${isSelectionActive ? 'animate-in slide-in-from-bottom-2 fade-in duration-200' : 'portal-sheet-out pointer-events-none'}`}>
          <div className="rounded-[22px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 p-3.5 shadow-[0_8px_32px_rgba(0,0,0,0.14)] dark:shadow-[0_8px_32px_rgba(0,0,0,0.4)] space-y-2.5">
            <div className="flex items-center justify-between gap-3 text-xs text-slate-700 dark:text-slate-300">
              <span>{lastSelectionRef.current.count} item dipilih</span>
              <span className="font-bold font-mono text-slate-950 dark:text-slate-100"><CountUpRupiah value={lastSelectionRef.current.grossAmount} duration={350} /></span>
            </div>
            <button
              type="button"
              onClick={() => setIsReviewOpen(true)}
              className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-[#064e3b] hover:bg-[#047857] py-3 text-sm font-bold text-[#bef264] shadow-xs active:scale-[0.98] transition cursor-pointer"
            >
              Tinjau pembayaran
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      <BottomSheet
        open={isReviewOpen}
        onClose={() => { if (!isCheckingOut) setIsReviewOpen(false) }}
        title="Tinjau pembayaran"
        subtitle="Periksa item dan total sebelum membuat pembayaran"
        footer={
          transferInReview ? (
            <div className="w-full rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-200">
              Masih ada bukti transfer yang sedang dicek petugas. Pembayaran baru bisa dibuat setelah hasilnya keluar.
            </div>
          ) : !paymentMethod ? (
            <div className="w-full space-y-2">
              <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/40 p-3 text-xs text-amber-800 dark:text-amber-200 text-left">
                <p className="font-semibold">Pembayaran Online Belum Tersedia</p>
                <p className="mt-1 text-[11px] leading-relaxed">
                  {billingData.gatewayInfo?.unavailableReason || 'Pembayaran online belum dibuka. Silakan bayar tunai di loket pesantren.'}
                </p>
              </div>
              <button
                type="button"
                disabled
                className="w-full min-h-12 rounded-xl bg-slate-200 dark:bg-slate-800 px-4 py-3 text-sm font-bold text-slate-400 cursor-not-allowed"
              >
                Pembayaran Online Belum Dibuka
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isCheckingOut || (paymentMethod === 'MANUAL_TRANSFER' && !destinationAccountId)}
              onClick={handleProceedCheckout}
              className="w-full min-h-12 rounded-xl bg-[#064e3b] px-4 py-3 text-sm font-bold text-[#bef264] disabled:opacity-50"
            >
              {isCheckingOut ? 'Membuat pembayaran…' : paymentMethod === 'MANUAL_TRANSFER'
                ? `Lanjut transfer ±${formatRupiah(selectedItemsSummary.totalCharged)}`
                : `Buat pembayaran ${formatRupiah(selectedItemsSummary.totalCharged)}`}
            </button>
          )
        }
      >
        <div className="space-y-5 text-sm">
          <div>
            <h4 className="font-bold text-slate-900 dark:text-slate-100">Item yang dipilih</h4>
            <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800 border-y border-slate-200 dark:border-slate-800">
              {selectedItemsSummary.items.map((item, index) => (
                <div key={`${item.obligationId ?? item.itemType}-${index}`} className="flex justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{item.label}</p>
                    <p className="text-xs text-slate-600 dark:text-slate-400">{item.periodLabel}</p>
                  </div>
                  <span className="shrink-0 font-mono font-semibold text-slate-900 dark:text-slate-100">{formatRupiah(item.amount)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            <h4 className="font-bold text-slate-900 dark:text-slate-100">Cara pembayaran</h4>
            {availableMethods.length === 0 && (
              <p className="text-xs text-slate-600 dark:text-slate-400">Belum ada cara pembayaran online yang tersedia.</p>
            )}
            {availableMethods.length > 1 && (
              <div className="grid gap-2" role="radiogroup" aria-label="Cara pembayaran">
                {availableMethods.map(method => {
                  const active = paymentMethod === method
                  return (
                    <label key={method} className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${active ? 'border-emerald-700 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950/60' : 'border-slate-200 dark:border-slate-700'}`}>
                      <input type="radio" name="payment-method" className="mt-1 accent-emerald-700" checked={active} onChange={() => setChosenMethod(method)} />
                      <span>
                        <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">
                          {method === 'MANUAL_TRANSFER' ? 'Transfer bank + unggah bukti' : 'Virtual Account BRI (BRIVA)'}
                        </span>
                        <span className="block text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                          {method === 'MANUAL_TRANSFER'
                            ? 'Transfer dari bank mana saja, lalu kirim foto bukti. Dicek petugas.'
                            : 'Bayar lewat BRImo/ATM/bank lain. Terkonfirmasi otomatis.'}
                        </span>
                      </span>
                    </label>
                  )
                })}
              </div>
            )}
            {availableMethods.length === 1 && (
              <div className="rounded-xl border border-emerald-700 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950/60 p-3">
                <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  {paymentMethod === 'MANUAL_TRANSFER' ? 'Transfer bank + unggah bukti' : 'Virtual Account BRI (BRIVA)'}
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                  {paymentMethod === 'MANUAL_TRANSFER'
                    ? 'Transfer dari bank mana saja ke rekening Koperasi, lalu kirim foto bukti untuk dicek petugas.'
                    : 'Transfer via BRImo, ATM BRI, AgenBRILink, atau Bank Lain'}
                </p>
              </div>
            )}
          </div>
          {paymentMethod === 'MANUAL_TRANSFER' && (
            <div className="portal-rise space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-slate-100">Rekening tujuan</h4>
              <div className="grid gap-2" role="radiogroup" aria-label="Rekening tujuan">
                {channels.transfer.accounts.map(account => {
                  const active = destinationAccountId === account.id
                  return (
                    <label key={account.id} className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${active ? 'border-emerald-700 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950/60' : 'border-slate-200 dark:border-slate-700'}`}>
                      <input type="radio" name="destination-account" className="mt-1 accent-emerald-700" checked={active} onChange={() => setAccountId(account.id)} />
                      <span className="min-w-0">
                        <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">{account.bankName} · <span className="font-mono">{account.accountNumber}</span></span>
                        <span className="block text-[11px] text-slate-600 dark:text-slate-400">a.n. {account.accountHolder}{account.notes ? ` — ${account.notes}` : ''}</span>
                      </span>
                    </label>
                  )
                })}
              </div>
            </div>
          )}
          {paymentMethod === 'MANUAL_TRANSFER' && selectedItemsSummary.cooperativeFee > 0 && channels.transfer.feeDeductEnabled && (
            <div className="space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-slate-100">Biaya admin {formatRupiah(selectedItemsSummary.cooperativeFee)}</h4>
              <div className="grid gap-2" role="radiogroup" aria-label="Pembebanan biaya admin">
                <label className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${!selectedItemsSummary.deducting ? 'border-emerald-700 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950/60' : 'border-slate-200 dark:border-slate-700'}`}>
                  <input type="radio" name="fee-mode" className="mt-1 accent-emerald-700" checked={!selectedItemsSummary.deducting} onChange={() => setFeeMode('ADD')} />
                  <span>
                    <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">Tambahkan ke transfer</span>
                    <span className="block text-[11px] text-slate-600 dark:text-slate-400">
                      Transfer {formatRupiah(selectedItemsSummary.grossAmount + selectedItemsSummary.cooperativeFee)}, masuk utuh {formatRupiah(selectedItemsSummary.grossAmount)}.
                    </span>
                  </span>
                </label>
                <label className={`flex items-start gap-3 rounded-xl border p-3 ${selectedItemsSummary.canDeduct ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'} ${selectedItemsSummary.deducting ? 'border-emerald-700 bg-emerald-50 dark:border-emerald-500 dark:bg-emerald-950/60' : 'border-slate-200 dark:border-slate-700'}`}>
                  <input type="radio" name="fee-mode" className="mt-1 accent-emerald-700" disabled={!selectedItemsSummary.canDeduct}
                    checked={selectedItemsSummary.deducting} onChange={() => setFeeMode('DEDUCT')} />
                  <span>
                    <span className="block text-xs font-bold text-slate-900 dark:text-slate-100">Potong dari nominal</span>
                    <span className="block text-[11px] text-slate-600 dark:text-slate-400">
                      {selectedItemsSummary.canDeduct
                        ? `Transfer ${formatRupiah(selectedItemsSummary.grossAmount)}, masuk ${formatRupiah(selectedItemsSummary.grossAmount - selectedItemsSummary.cooperativeFee)} (dari Uang Jajan/cicilan).`
                        : 'Hanya bisa jika ada Uang Jajan atau cicilan USPP di atas biaya admin. Tagihan seperti SPP harus dibayar penuh.'}
                    </span>
                  </span>
                </label>
              </div>
            </div>
          )}
          <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
            <div className="flex justify-between text-slate-700 dark:text-slate-300"><span>Subtotal</span><span className="font-mono">{formatRupiah(selectedItemsSummary.grossAmount)}</span></div>
            <div className="flex justify-between text-slate-700 dark:text-slate-300">
              <span>Biaya admin Koperasi{selectedItemsSummary.deducting ? ' (dipotong dari nominal)' : ''}</span>
              <span className="font-mono">{selectedItemsSummary.deducting ? '−' : ''}{formatRupiah(selectedItemsSummary.cooperativeFee)}</span>
            </div>
            {selectedItemsSummary.isTransfer && (
              <div className="flex justify-between text-slate-700 dark:text-slate-300"><span>Kode unik</span><span className="text-xs">ditambahkan sistem (Rp1–Rp{uniqueCodeMax.toLocaleString('id-ID')})</span></div>
            )}
            <div className="flex justify-between border-t border-slate-200 dark:border-slate-800 pt-2 font-bold text-slate-950 dark:text-slate-100">
              <span>{selectedItemsSummary.isTransfer ? 'Perkiraan transfer' : 'Total dibayar'}</span>
              <span className="font-mono">{formatRupiah(selectedItemsSummary.totalCharged)}{selectedItemsSummary.isTransfer ? ' + kode unik' : ''}</span>
            </div>
            {selectedItemsSummary.deducting && (
              <p className="text-xs text-slate-600 dark:text-slate-400">Yang masuk ke tagihan/saldo: {formatRupiah(selectedItemsSummary.credited)}.</p>
            )}
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {selectedItemsSummary.isTransfer
                ? 'Nominal transfer pasti (dengan kode unik) muncul di langkah berikutnya.'
                : 'Nominal final dikonfirmasi oleh server sebelum instruksi pembayaran diterbitkan.'}
            </p>
          </div>
        </div>
      </BottomSheet>

      <TransferSheet transfer={transferSheet} open={Boolean(transferSheet)} onClose={() => setTransferSheet(null)} />

      {/* 8. MODAL INSTRUKSI PEMBAYARAN BRIVA */}
      <BottomSheet
        open={Boolean(isModalOpen && checkoutResult)}
        onClose={() => setIsModalOpen(false)}
        title="Petunjuk Pembayaran"
        subtitle="Menunggu pembayaran — selesaikan sesuai instruksi di bawah"
        icon={<CheckCircle2 className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />}
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setIsModalOpen(false)
                router.push('/portal-ortu/riwayat')
              }}
              className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 py-2.5 px-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer active:scale-95 transition"
            >
              Lihat di Riwayat
            </button>
            <button
              type="button"
              onClick={() => setIsModalOpen(false)}
              className="flex-1 min-h-[44px] rounded-xl bg-[#064e3b] hover:bg-[#047857] py-2.5 px-3 text-xs font-bold text-[#bef264] shadow-xs cursor-pointer active:scale-95 transition"
            >
              Tutup petunjuk
            </button>
          </>
        }
      >
        {checkoutResult && (
          <div className="space-y-4">
            <div className="flex justify-center" aria-hidden>
              <span className="portal-pop flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300">
                <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path className="portal-check-path" d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </span>
            </div>
            {/* Kartu Total Transfer */}
            <div className="rounded-2xl bg-slate-50/90 dark:bg-slate-800/60 p-4 border border-slate-200/80 dark:border-slate-700 text-center space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total yang Harus Ditransfer
              </p>
              <p className="text-2xl font-black text-slate-950 dark:text-slate-100 font-mono tracking-tight">
                {formatRupiah(checkoutResult.order.totalCharged)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Termasuk biaya admin Koperasi {formatRupiah(checkoutResult.order.cooperativeAdminFee)}
              </p>
            </div>

            {/* Virtual Account Number */}
            {checkoutResult.checkout.vaNumber && (
              <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/40 p-4 text-center space-y-2">
                <span className="text-xs font-bold text-emerald-950 dark:text-emerald-200">Nomor Virtual Account BRI (BRIVA)</span>
                <div className="flex items-center justify-center gap-2">
                  <span className="font-mono text-xl sm:text-2xl font-black text-emerald-950 dark:text-emerald-100 tracking-wider whitespace-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden py-0.5">
                    {checkoutResult.checkout.vaNumber}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyVa(checkoutResult.checkout.vaNumber!)}
                    className="rounded-lg bg-white dark:bg-slate-800 p-1.5 border border-emerald-200 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-slate-700 shadow-2xs cursor-pointer active:scale-95 transition"
                    aria-label="Salin nomor Virtual Account"
                  >
                    {copied ? <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
                <div className="flex items-center justify-center gap-1.5 text-[11px] text-emerald-800 dark:text-emerald-300 font-medium">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Berlaku 24 jam (sampai {formatPortalTimeWib(checkoutResult.order.expiresAt)})
                  </span>
                </div>
              </div>
            )}

            {/* Petunjuk Pembayaran BRIVA */}
            <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2 border-t border-slate-100 dark:border-slate-800 pt-3.5">
              <p className="font-bold text-slate-900 dark:text-slate-200">Cara Pembayaran BRIVA:</p>
              <ul className="list-disc pl-4 space-y-1.5 text-slate-600 dark:text-slate-400 leading-relaxed">
                <li><strong>BRImo:</strong> Login &gt; Bayar/Beli &gt; Pembayaran &gt; BRIVA &gt; Masukkan nomor BRIVA di atas.</li>
                <li><strong>ATM BRI:</strong> Transaksi Lain &gt; Pembayaran &gt; Lainnya &gt; BRIVA &gt; Masukkan nomor BRIVA.</li>
                <li><strong>Transfer Bank Lain:</strong> Transfer Antar-Bank &gt; Pilih Bank BRI (kode 002) &gt; Masukkan nomor BRIVA sebagai rekening tujuan.</li>
                <li>Pastikan nominal transfer tepat Rp{checkoutResult.order.totalCharged.toLocaleString('id-ID')}.</li>
                <li>Pembayaran terverifikasi otomatis dalam sistem tanpa perlu konfirmasi manual.</li>
              </ul>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  )
}
