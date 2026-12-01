'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import { toast } from 'sonner'
import {
  CheckCircle,
  Clock,
  Question,
  Spinner,
  XCircle,
  ArrowUpRight,
  ArrowDownLeft,
  Receipt,
  CaretRight,
  CalendarBlank,
  GraduationCap,
  BookOpen,
  Heartbeat,
  Trophy,
  ForkKnife,
  TShirt,
  type Icon as PhosphorIcon,
} from '@phosphor-icons/react'
import {
  formatPortalDateShortWib,
  formatPortalMonthYearWib,
  formatRupiah,
  formatTanggalId,
} from '@/lib/portal/format'
import type { PortalTransactionHistoryItem } from '@/lib/portal/finance'
import type { LetterheadProfile } from '@/lib/print/letterhead'
import { cancelSubmission } from '../tagihan/actions'
import { UploadBukti } from '../tagihan/_upload-bukti'
import { ReceiptModal } from './_receipt-modal'

/** Ikon + warna badge per jenis pembayaran. */
function paymentStyle(item: PortalTransactionHistoryItem): { Icon: PhosphorIcon; badge: string } {
  const key = `${item.items?.[0]?.itemType ?? ''} ${item.title}`.toUpperCase()
  if (/USPP|BANGUNAN|PANGKAL/.test(key))
    return { Icon: GraduationCap, badge: 'bg-indigo-50 text-indigo-600 ring-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-900/60' }
  if (/EHB|EVALUASI/.test(key))
    return { Icon: BookOpen, badge: 'bg-violet-50 text-violet-600 ring-violet-100 dark:bg-violet-950/50 dark:text-violet-300 dark:ring-violet-900/60' }
  if (/KESEHATAN|POSKESTREN/.test(key))
    return { Icon: Heartbeat, badge: 'bg-rose-50 text-rose-600 ring-rose-100 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-900/60' }
  if (/EKSTRA/.test(key))
    return { Icon: Trophy, badge: 'bg-amber-50 text-amber-600 ring-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900/60' }
  if (/MAKAN/.test(key))
    return { Icon: ForkKnife, badge: 'bg-orange-50 text-orange-600 ring-orange-100 dark:bg-orange-950/50 dark:text-orange-300 dark:ring-orange-900/60' }
  if (/NYUCI|LAUNDRY/.test(key))
    return { Icon: TShirt, badge: 'bg-teal-50 text-teal-600 ring-teal-100 dark:bg-teal-950/50 dark:text-teal-300 dark:ring-teal-900/60' }
  if (/SPP/.test(key))
    return { Icon: CalendarBlank, badge: 'bg-emerald-50 text-emerald-600 ring-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900/60' }
  return { Icon: Receipt, badge: 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700' }
}

export type LegacyRiwayatItem = {
  id: string
  kategori: 'SPP' | 'NON_SPP'
  rincian: string[]
  jumlah: number
  metode: 'TRANSFER' | 'QRIS'
  bank: string | null
  buktiUrl: string | null
  status: 'menunggu_konfirmasi' | 'terkonfirmasi' | 'ditolak' | 'dibatalkan'
  rejectReason: string | null
  createdAt: string
}

const LEGACY_STATUS_META = {
  menunggu_konfirmasi: {
    label: 'Menunggu',
    cls: 'bg-amber-100 text-amber-800',
    icon: Clock,
  },
  terkonfirmasi: {
    label: 'Terkonfirmasi',
    cls: 'bg-emerald-100 text-emerald-800',
    icon: CheckCircle,
  },
  ditolak: {
    label: 'Ditolak',
    cls: 'bg-rose-100 text-rose-800',
    icon: XCircle,
  },
  dibatalkan: {
    label: 'Dibatalkan',
    cls: 'bg-slate-100 text-slate-600',
    icon: XCircle,
  },
} as const

const METHOD_LABEL: Record<string, string> = {
  BRI_VA: 'BRIVA', BRI: 'BRIVA', MANUAL_TRANSFER: 'Transfer bank', TRANSFER: 'Transfer bank', CASH: 'Tunai loket',
}
function formatMethod(value: string | null | undefined): string {
  return value ? METHOD_LABEL[value] || value : ''
}

function formatPortalStatus(status: string, method?: string | null): string {
  if (status === 'PENDING' && method === 'MANUAL_TRANSFER') return 'Diproses'
  switch (status) {
    case 'PAID':
    case 'COMPLETED':
      return 'Lunas'
    case 'PENDING':
      return 'Menunggu Bayar'
    case 'EXPIRED':
      return 'Kedaluwarsa'
    case 'CANCELLED':
      return 'Dibatalkan'
    default:
      return status
  }
}

function formatTanggalDmy(dateStr: string): string {
  return formatPortalDateShortWib(dateStr)
}

function getMonthYearHeader(dateStr: string): string {
  return formatPortalMonthYearWib(dateStr)
}

interface RiwayatClientProps {
  history: PortalTransactionHistoryItem[]
  santri: {
    nama: string
    nis: string
    asrama?: string | null
    kamar?: string | null
  }
  letterheadProfile?: LetterheadProfile | null
  legacyItems?: LegacyRiwayatItem[]
  loadError?: boolean
}

export function RiwayatClient({
  history,
  santri,
  letterheadProfile,
  legacyItems = [],
  loadError = false,
}: RiwayatClientProps) {
  const router = useRouter()
  const [filter, setFilter] = useState<'ALL' | 'TAGIHAN' | 'UANG_JAJAN' | 'LEGACY'>('ALL')
  const [selectedReceipt, setSelectedReceipt] = useState<PortalTransactionHistoryItem | null>(null)
  // Kuitansi tetap dirender sebentar setelah ditutup agar animasi keluar sempat berjalan.
  const [receiptView, setReceiptView] = useState<PortalTransactionHistoryItem | null>(null)
  if (selectedReceipt && receiptView !== selectedReceipt) setReceiptView(selectedReceipt)
  useEffect(() => {
    if (selectedReceipt) return
    const t = setTimeout(() => setReceiptView(null), 250)
    return () => clearTimeout(t)
  }, [selectedReceipt])
  const [uploadFor, setUploadFor] = useState<string | null>(null)
  const [confirmCancelLegacyId, setConfirmCancelLegacyId] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<string | null>(null)

  async function handleCancelLegacy(id: string) {
    if (cancelling) return
    setCancelling(id)
    const res = await cancelSubmission(id)
    setCancelling(null)
    if ('error' in res) {
      toast.error(res.error)
      return
    }
    toast.success('Pengajuan dibatalkan.')
    setConfirmCancelLegacyId(null)
    router.refresh()
  }

  const filteredHistory = history.filter((item) => {
    if (filter === 'ALL') return true
    if (filter === 'TAGIHAN') return item.category === 'TAGIHAN'
    if (filter === 'UANG_JAJAN') return item.category === 'UANG_JAJAN'
    return false
  })

  // Grouping riwayat berdasarkan Bulan & Tahun
  const groupedHistory = filteredHistory.reduce<Record<string, PortalTransactionHistoryItem[]>>(
    (acc, item) => {
      const groupKey = getMonthYearHeader(item.createdAt)
      if (!acc[groupKey]) acc[groupKey] = []
      acc[groupKey].push(item)
      return acc
    },
    {}
  )

  return (
    <div className="space-y-4">
      {loadError && (
        <div role="alert" className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-950 dark:text-amber-200">
          <p className="font-semibold">Sebagian riwayat belum dapat dimuat.</p>
          <p className="mt-1">Coba muat ulang untuk melihat data terbaru.</p>
          <button
            type="button"
            onClick={() => router.refresh()}
            className="mt-2 min-h-11 font-bold text-amber-900 dark:text-amber-300 underline underline-offset-2"
          >
            Coba lagi
          </button>
        </div>
      )}

      {/* 1. Segmented Filter Control */}
      <nav
        aria-label="Filter Kategori Riwayat"
        className="p-1 rounded-2xl bg-slate-100/90 dark:bg-slate-900/90 border border-slate-200/50 dark:border-slate-800 flex gap-1 text-xs font-bold text-slate-500"
      >
        <button
          type="button"
          onClick={() => setFilter('ALL')}
          className={`flex-1 min-h-[38px] rounded-xl font-bold transition-all duration-200 active:scale-[0.98] cursor-pointer flex items-center justify-center ${
            filter === 'ALL'
              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-100 shadow-2xs'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Semua
        </button>
        <button
          type="button"
          onClick={() => setFilter('TAGIHAN')}
          className={`flex-1 min-h-[38px] rounded-xl font-bold transition-all duration-200 active:scale-[0.98] cursor-pointer flex items-center justify-center ${
            filter === 'TAGIHAN'
              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-100 shadow-2xs'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Tagihan
        </button>
        <button
          type="button"
          onClick={() => setFilter('UANG_JAJAN')}
          className={`flex-1 min-h-[38px] rounded-xl font-bold transition-all duration-200 active:scale-[0.98] cursor-pointer flex items-center justify-center ${
            filter === 'UANG_JAJAN'
              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-100 shadow-2xs'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          Uang Jajan
        </button>
        {legacyItems.length > 0 && (
          <button
            type="button"
            onClick={() => setFilter('LEGACY')}
            className={`flex-1 min-h-[38px] rounded-xl font-bold transition-all duration-200 active:scale-[0.98] cursor-pointer flex items-center justify-center gap-1 ${
              filter === 'LEGACY'
                ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-slate-100 shadow-2xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <span>Manual</span>
            <span className="inline-flex items-center px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold">
              {legacyItems.length}
            </span>
          </button>
        )}
      </nav>

      {/* 2. Daftar Transaksi Riwayat Berdasarkan Grup Bulan */}
      {filter !== 'LEGACY' && (
        <>
          {filteredHistory.length === 0 && !loadError ? (
            <div className="flex flex-col items-center justify-center gap-2 py-14 text-center">
              <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 flex items-center justify-center border border-slate-200/60 dark:border-slate-700">
                <Question className="w-5 h-5" weight="duotone" />
              </div>
              <p className="text-sm font-bold text-slate-800 dark:text-slate-200">Belum ada riwayat transaksi</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">Tidak ada transaksi pada kategori yang dipilih.</p>
              <Link
                href="/portal-ortu/tagihan"
                className="pt-1 text-xs font-bold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:underline"
              >
                Lihat Tagihan Aktif &rarr;
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {Object.entries(groupedHistory).map(([monthYear, items]) => (
                <div key={monthYear} className="space-y-2">
                  <div className="flex items-baseline justify-between px-1 pt-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-200 tracking-tight">{monthYear}</h2>
                    <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">{items.length} transaksi</span>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-2xs overflow-hidden">
                    {items.map((item, idx) => {
                      const isPaid = item.status === 'PAID' || item.status === 'COMPLETED'
                      const isCancelled = item.status === 'CANCELLED' || item.status === 'EXPIRED'
                      const isPending = item.status === 'PENDING'
                      const isTopUp = item.type === 'TOPUP'
                      const isWithdrawal = item.type === 'WITHDRAWAL'
                      const canOpenReceipt =
                        item.isReceiptable !== undefined
                          ? item.isReceiptable
                          : isPaid && (item.type === 'PAYMENT' || item.type === 'TOPUP')
                      const dateStr = formatTanggalDmy(item.createdAt)

                      return (
                        <div
                          key={item.id}
                          onClick={() => {
                            if (canOpenReceipt) {
                              setSelectedReceipt(item)
                            }
                          }}
                          style={{ '--i': idx } as React.CSSProperties}
                          className={`portal-stagger px-4 py-3.5 flex items-center justify-between gap-3 transition ${
                            isCancelled ? 'opacity-65' : ''
                          } ${
                            canOpenReceipt
                              ? 'cursor-pointer hover:bg-slate-50/70 dark:hover:bg-slate-800/50 active:bg-slate-50 dark:active:bg-slate-800/70'
                              : ''
                          }`}
                        >
                          {/* Sisi Kiri: Icon Tile Color-Role & Detail */}
                          <div className="flex items-center gap-3 min-w-0 pr-1">
                            <div
                              className={`w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ring-1 ring-inset ${
                                isCancelled
                                  ? 'bg-rose-50 text-rose-600 ring-rose-100 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-900/60'
                                  : isTopUp
                                  ? 'bg-cyan-50 text-cyan-600 ring-cyan-100 dark:bg-cyan-950/50 dark:text-cyan-300 dark:ring-cyan-900/60'
                                  : isWithdrawal
                                  ? 'bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700'
                                  : isPending
                                  ? 'bg-yellow-50 text-yellow-600 ring-yellow-100 dark:bg-yellow-950/50 dark:text-yellow-300 dark:ring-yellow-900/60'
                                  : paymentStyle(item).badge
                              }`}
                            >
                              {isCancelled ? (
                                <XCircle className="h-5 w-5" weight="duotone" />
                              ) : isTopUp ? (
                                <ArrowDownLeft className="h-5 w-5" weight="duotone" />
                              ) : isWithdrawal ? (
                                <ArrowUpRight className="h-5 w-5" weight="duotone" />
                              ) : isPending ? (
                                <Clock className="h-5 w-5" weight="duotone" />
                              ) : (
                                (() => {
                                  const { Icon: PaymentIcon } = paymentStyle(item)
                                  return <PaymentIcon className="h-5 w-5" weight="duotone" />
                                })()
                              )}
                            </div>

                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 line-clamp-2 leading-snug">
                                {item.title.replace(/^Pembayaran\s+/i, '')}
                              </p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {dateStr}
                                {item.method || item.channel ? ` · ${formatMethod(item.method || item.channel)}` : ''}
                              </p>
                            </div>
                          </div>

                          {/* Sisi Kanan: Nominal & Kuitansi / Status */}
                          <div className="text-right shrink-0 flex flex-col items-end gap-1">
                            <p
                              className={`text-sm font-bold font-mono leading-none tabular-nums ${
                                isCancelled
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : isTopUp
                                  ? 'text-cyan-800 dark:text-cyan-300'
                                  : 'text-slate-950 dark:text-slate-100'
                              }`}
                            >
                              {isTopUp
                                ? `+${formatRupiah(item.amount)}`
                                : isWithdrawal
                                ? `-${formatRupiah(item.amount)}`
                                : formatRupiah(item.amount)}
                            </p>

                            <div className="flex items-center gap-1.5">
                              {canOpenReceipt ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setSelectedReceipt(item)
                                  }}
                                  className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-emerald-700/90 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 cursor-pointer active:scale-95 transition"
                                >
                                  <span>Lihat kuitansi</span>
                                  <CaretRight className="w-3 h-3" weight="bold" />
                                </button>
                              ) : isPending ? (
                                <Link
                                  href="/portal-ortu/tagihan"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-0.5 text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline"
                                >
                                  <span>Bayar</span>
                                  <CaretRight className="w-3 h-3" weight="bold" />
                                </Link>
                              ) : isCancelled ? (
                                <span className="inline-flex items-center rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/60 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300 whitespace-nowrap">
                                  {formatPortalStatus(item.status, item.method)}
                                </span>
                              ) : (
                                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                                  {item.movementType === 'WITHDRAWAL_KOLEKTIF_RETURN'
                                    ? 'Dikembalikan'
                                    : item.movementType === 'REVERSAL'
                                    ? 'Koreksi'
                                    : isWithdrawal
                                    ? 'Tercairkan'
                                    : formatPortalStatus(item.status, item.method)}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* 3. Pengajuan Bukti Transfer Manual (Legacy Section) */}
      {filter === 'LEGACY' && (
        <div className="space-y-3 pt-1">
          <div className="rounded-2xl bg-amber-50/70 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 border border-amber-200/50 dark:border-amber-900/40">
            <p className="font-bold">Arsip Pengajuan Manual</p>
            <p className="mt-0.5 text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed">
              Daftar pengajuan bukti transfer bank dari periode sebelum pembayaran online otomatis diaktifkan.
            </p>
          </div>

          <div className="space-y-2.5">
            {legacyItems.map((item, idx) => {
              const meta = LEGACY_STATUS_META[item.status]
              const StatusIcon = meta.icon
              const bisaBatal = item.status === 'menunggu_konfirmasi' || item.status === 'ditolak'
              const bisaUpload =
                item.status === 'ditolak' || (item.status === 'menunggu_konfirmasi' && !item.buktiUrl)

              return (
                <div
                  key={item.id}
                  style={{ '--i': idx } as React.CSSProperties}
                  className="portal-stagger p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xs space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                      {item.kategori === 'SPP' ? 'SPP Bulanan' : 'Non-SPP'}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${meta.cls}`}
                    >
                      <StatusIcon className="w-3 h-3" />
                      {meta.label}
                    </span>
                  </div>

                  <div>
                    <p className="text-base font-bold font-mono text-slate-950 dark:text-slate-100">
                      {formatRupiah(item.jumlah)}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{item.rincian.join(', ')}</p>
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 font-medium font-mono">
                      {item.metode === 'TRANSFER'
                        ? item.bank
                          ? `Transfer · ${item.bank}`
                          : 'Transfer bank'
                        : 'QRIS'}
                      {' · '}Diajukan {formatTanggalId(item.createdAt)}
                    </p>
                  </div>

                  {item.status === 'ditolak' && item.rejectReason && (
                    <div className="rounded-xl bg-red-50 dark:bg-red-950/40 p-2.5 text-xs text-red-900 dark:text-red-200 border border-red-200/80 dark:border-red-900/40 space-y-1">
                      <span className="font-bold text-red-800 dark:text-red-300 block text-[11px]">Alasan Penolakan:</span>
                      <p className="text-xs text-red-700 dark:text-red-400 leading-relaxed">{item.rejectReason}</p>
                    </div>
                  )}

                  {item.status === 'menunggu_konfirmasi' && !item.buktiUrl && (
                    <p className="rounded-xl bg-amber-50 dark:bg-amber-950/40 p-2.5 text-xs text-amber-800 dark:text-amber-300">
                      Bukti transfer belum diunggah.
                    </p>
                  )}

                  {(bisaUpload || bisaBatal) && (
                    <div className="pt-1">
                      {bisaUpload && uploadFor === item.id ? (
                        <UploadBukti
                          submissionId={item.id}
                          buttonLabel={
                            item.status === 'ditolak' ? 'Kirim Ulang Bukti' : 'Kirim Bukti Pembayaran'
                          }
                          onDone={() => {
                            setUploadFor(null)
                            router.refresh()
                          }}
                        />
                      ) : confirmCancelLegacyId === item.id ? (
                        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/40 p-2.5 space-y-2 text-xs">
                          <p className="text-rose-900 dark:text-rose-200 font-medium">
                            Batalkan pengajuan ini? Anda bisa membuat pembayaran baru setelahnya.
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={cancelling === item.id}
                              onClick={() => setConfirmCancelLegacyId(null)}
                              className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 py-1.5 font-semibold text-slate-700 dark:text-slate-200"
                            >
                              Kembali
                            </button>
                            <button
                              type="button"
                              disabled={cancelling === item.id}
                              onClick={() => handleCancelLegacy(item.id)}
                              className="flex-1 rounded-lg bg-rose-600 hover:bg-rose-700 py-1.5 font-bold text-white flex items-center justify-center gap-1.5 disabled:opacity-60"
                            >
                              {cancelling === item.id && <Spinner className="w-3.5 h-3.5 animate-spin" />}
                              Ya, Batalkan
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex gap-2">
                          {bisaUpload && (
                            <button
                              type="button"
                              onClick={() => setUploadFor(item.id)}
                              className="flex-1 rounded-xl bg-[#064e3b] hover:bg-[#047857] py-2 text-xs font-bold text-[#bef264] active:scale-95 transition cursor-pointer min-h-[38px]"
                            >
                              {item.status === 'ditolak' ? 'Upload Ulang Bukti' : 'Upload Bukti'}
                            </button>
                          )}
                          {bisaBatal && (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelLegacyId(item.id)}
                              disabled={cancelling === item.id}
                              className="flex-1 rounded-xl bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/60 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 disabled:opacity-60 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition min-h-[38px] border border-rose-200 dark:border-rose-900/50"
                            >
                              Batalkan
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* 4. Modal Kuitansi Resmi Modern Sah */}
      {receiptView && (
        <ReceiptModal
          open={!!selectedReceipt}
          item={receiptView}
          santri={santri}
          letterheadProfile={letterheadProfile}
          onClose={() => setSelectedReceipt(null)}
        />
      )}
    </div>
  )
}
