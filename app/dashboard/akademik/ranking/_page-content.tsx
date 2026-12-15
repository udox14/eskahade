'use client'

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react'
import { toast } from 'sonner'
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  Check,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  Pencil,
  Printer,
  RefreshCw,
  Trophy,
  Upload,
  X,
} from 'lucide-react'
import { DashboardPageHeader } from '@/components/dashboard/page-header'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { downloadPdfFromHtml, useReactToPrint } from '@/lib/pdf/client'
import {
  formatAsramaKamar,
  parseOptionalNumber,
  type ImportKejuaraanDiffResult,
  type ImportKejuaraanParsedItem,
  type KejuaraanRank,
  type KejuaraanRow,
  type KejuaraanSumber,
  type SantriKejuaraanOption,
} from '@/lib/akademik/ranking-utils'
import {
  clearKejuaraanSlot,
  getJuaraUmum,
  getRecalcKelasList,
  getSantriByKelas,
  getTahunAjaranListForRanking,
  importKejuaraan,
  previewImportKejuaraan,
  recalcKejuaraanKelas,
  saveKejuaraanRow,
} from './actions'
import {
  exportLampiranSkExcel,
  exportMailMergeKejuaraanExcel,
} from './_ranking-export'
import {
  getLampiranSkPageStyle,
  LampiranSkPdfView,
} from './_ranking-pdf-view'

type TahunAjaranOption = {
  id: number
  nama: string
  is_active: number
}

type RowStatus = 'saving' | 'saved' | 'error'

type EditRow = {
  rank: KejuaraanRank
  sumber: KejuaraanSumber
  riwayat_pendidikan_id: string | null
  hadSavedSlot: boolean
  kelas_id: string
  kelas_nama: string
  tahun_ajaran_id: number | null
  tahun_ajaran: string | null
  marhalah_nama: string
  marhalah_urutan: number
  wali_kelas: string
  santri_nama: string
  nis: string
  asrama: string
  kamar: string
  jumlah: string
  rata: string
}

type PendingSlotSave = {
  slotKey: string
  semester: number
  row: EditRow
  revision: number
}

type RecalcFailure = {
  kelasId: string
  kelasNama: string
  error: string
}

const AUTOSAVE_DELAY_MS = 800

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg) return msg
  }
  return fallback
}

function slotKeyOf(semester: number, kelasId: string, rank: number): string {
  return `${semester}:${kelasId}:${rank}`
}

function sanitizeDecimalInput(raw: string): string {
  return raw.replace(/[^0-9.,]/g, '')
}

function toNumericKejuaraanRows(rows: EditRow[]): KejuaraanRow[] {
  return rows.map(r => {
    const jmlParsed = parseOptionalNumber(r.jumlah)
    const rataParsed = parseOptionalNumber(r.rata)
    return {
      rank: r.rank,
      sumber: r.sumber,
      riwayat_pendidikan_id: r.riwayat_pendidikan_id,
      kelas_id: r.kelas_id,
      kelas_nama: r.kelas_nama,
      tahun_ajaran_id: r.tahun_ajaran_id,
      tahun_ajaran: r.tahun_ajaran,
      marhalah_nama: r.marhalah_nama,
      marhalah_urutan: r.marhalah_urutan,
      wali_kelas: r.wali_kelas,
      santri_nama: r.santri_nama,
      nis: r.nis,
      asrama: r.asrama,
      kamar: r.kamar,
      jumlah: jmlParsed.ok ? jmlParsed.value : null,
      rata: rataParsed.ok ? rataParsed.value : null,
    }
  })
}

function findCellInRow(raw: Record<string, unknown>, candidates: string[]): unknown {
  const normCandidates = new Set(candidates.map(c => c.trim().toLowerCase()))
  for (const [k, v] of Object.entries(raw)) {
    if (normCandidates.has(k.trim().replace(/\s+/g, ' ').toLowerCase())) {
      return v
    }
  }
  return ''
}

export default function JuaraUmumPage() {
  const confirm = useConfirm()

  const [tahunAjaranList, setTahunAjaranList] = useState<TahunAjaranOption[]>([])
  const [selectedTA, setSelectedTA] = useState<number | undefined>(undefined)
  const [selectedSemester, setSelectedSemester] = useState('1')
  const [loadedTahunAjaranNama, setLoadedTahunAjaranNama] = useState('-')
  const [loadedSemester, setLoadedSemester] = useState(1)

  const [rows, setRows] = useState<EditRow[]>([])
  const [santriByKelas, setSantriByKelas] = useState<Record<string, SantriKejuaraanOption[]>>({})
  const [loading, setLoading] = useState(false)
  const [rowStatus, setRowStatus] = useState<Record<string, RowStatus>>({})

  const [recalcing, setRecalcing] = useState(false)
  const [recalcKelas, setRecalcKelas] = useState('all')
  const [recalcProgress, setRecalcProgress] = useState({ done: 0, total: 0 })
  const [recalcFailures, setRecalcFailures] = useState<RecalcFailure[]>([])

  const [orientation, setOrientation] = useState<'landscape' | 'portrait'>('landscape')
  const [isExporting, setIsExporting] = useState(false)

  const [importing, setImporting] = useState(false)
  const [importItems, setImportItems] = useState<ImportKejuaraanParsedItem[]>([])
  const [importDiff, setImportDiff] = useState<ImportKejuaraanDiffResult | null>(null)
  const [importErrors, setImportErrors] = useState<string[]>([])
  const [confirmImportOpen, setConfirmImportOpen] = useState(false)

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const pdfRef = useRef<HTMLDivElement | null>(null)

  const pendingSlotsRef = useRef(new Map<string, PendingSlotSave>())
  const autosaveTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const autosaveInFlightRef = useRef(new Set<string>())
  const flushPromisesRef = useRef(new Map<string, Promise<boolean>>())
  const changeRevisionRef = useRef(0)
  const loadSeqRef = useRef(0)
  const loadedContextRef = useRef<{ taId: number | undefined; semester: number }>({
    taId: undefined,
    semester: 1,
  })

  const paper = orientation === 'landscape'
    ? { w: '330mm', h: '215mm' }
    : { w: '215mm', h: '330mm' }

  const kelasOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const r of rows) {
      if (!seen.has(r.kelas_id)) seen.set(r.kelas_id, r.kelas_nama)
    }
    return Array.from(seen, ([id, nama]) => ({ id, nama }))
  }, [rows])

  const numericExportRows = useMemo(() => toNumericKejuaraanRows(rows), [rows])

  const pageStyle = useMemo(() => getLampiranSkPageStyle(orientation), [orientation])

  const docTitleBase = useMemo(() => {
    const semLabel = loadedSemester === 2 ? 'Genap' : 'Ganjil'
    const taLabel = (loadedTahunAjaranNama || '-').replace(/\//g, '-')
    return `Lampiran_SK_Kejuaraan_Smt_${semLabel}_${taLabel}`
  }, [loadedSemester, loadedTahunAjaranNama])

  const handlePrintPdfView = useReactToPrint({
    contentRef: pdfRef,
    documentTitle: docTitleBase,
    pageStyle,
    onAfterPrint: () => toast.success('Dokumen kejuaraan dikirim ke printer.'),
    onPrintError: () => toast.error('Gagal mencetak lampiran kejuaraan.'),
  })

  const hasAnyPending = useCallback(() => {
    return pendingSlotsRef.current.size > 0 || autosaveInFlightRef.current.size > 0
  }, [])

  const clearSlotTimer = (key: string) => {
    const timer = autosaveTimersRef.current.get(key)
    if (timer !== undefined) {
      clearTimeout(timer)
      autosaveTimersRef.current.delete(key)
    }
  }

  const flushSlot = useCallback(async (key: string): Promise<boolean> => {
    if (!key) return true
    clearSlotTimer(key)

    const existingPromise = flushPromisesRef.current.get(key)
    if (existingPromise) return existingPromise

    if (!pendingSlotsRef.current.has(key)) return true

    const promise = (async (): Promise<boolean> => {
      autosaveInFlightRef.current.add(key)
      setRowStatus(s => ({ ...s, [key]: 'saving' }))

      try {
        while (pendingSlotsRef.current.has(key)) {
          const snap = pendingSlotsRef.current.get(key)
          if (!snap) break

          if (!snap.row.riwayat_pendidikan_id) {
            pendingSlotsRef.current.delete(key)
            break
          }

          const jmlParsed = parseOptionalNumber(snap.row.jumlah)
          const rataParsed = parseOptionalNumber(snap.row.rata)
          if (!jmlParsed.ok || !rataParsed.ok) {
            setRowStatus(s => ({ ...s, [key]: 'error' }))
            toast.error(!jmlParsed.ok ? jmlParsed.error : (!rataParsed.ok ? rataParsed.error : 'Nilai tidak valid.'))
            return false
          }

          const res = await saveKejuaraanRow(snap.semester, {
            kelas_id: snap.row.kelas_id,
            riwayat_pendidikan_id: snap.row.riwayat_pendidikan_id,
            ranking_kelas: snap.row.rank,
            jumlah: jmlParsed.value,
            rata: rataParsed.value,
          })

          if (res?.error) {
            setRowStatus(s => ({ ...s, [key]: 'error' }))
            toast.error(res.error)
            return false
          }

          const latest = pendingSlotsRef.current.get(key)
          if (latest && latest.revision === snap.revision) {
            pendingSlotsRef.current.delete(key)
          }

          setRows(prev =>
            prev.map(r =>
              r.kelas_id === snap.row.kelas_id && r.rank === snap.row.rank
                ? { ...r, sumber: 'sekpen', hadSavedSlot: true }
                : r
            )
          )
        }

        setRowStatus(s => ({ ...s, [key]: 'saved' }))
        return true
      } catch (err: unknown) {
        console.error('[kejuaraan] save row gagal:', err)
        setRowStatus(s => ({ ...s, [key]: 'error' }))
        toast.error(getErrorMessage(err, 'Gagal menyimpan baris kejuaraan.'))
        return false
      } finally {
        autosaveInFlightRef.current.delete(key)
        flushPromisesRef.current.delete(key)
      }
    })()

    flushPromisesRef.current.set(key, promise)
    return promise
  }, [])

  const flushAllPending = useCallback(async (): Promise<boolean> => {
    const keys = new Set<string>([
      ...pendingSlotsRef.current.keys(),
      ...autosaveInFlightRef.current.values(),
    ])
    if (!keys.size) return true
    const results = await Promise.all(Array.from(keys).map(k => flushSlot(k)))
    return results.every(Boolean)
  }, [flushSlot])

  const scheduleSlotAutosave = useCallback(
    (key: string, semester: number, row: EditRow, delay = AUTOSAVE_DELAY_MS) => {
      if (!row.riwayat_pendidikan_id) return
      clearSlotTimer(key)
      pendingSlotsRef.current.set(key, {
        slotKey: key,
        semester,
        row,
        revision: ++changeRevisionRef.current,
      })
      setRowStatus(s => ({ ...s, [key]: 'saving' }))
      const timer = setTimeout(() => {
        autosaveTimersRef.current.delete(key)
        void flushSlot(key)
      }, delay)
      autosaveTimersRef.current.set(key, timer)
    },
    [flushSlot]
  )

  const loadData = useCallback(
    async (taIdParam?: number, semesterParam?: number) => {
      const targetTaId = taIdParam ?? selectedTA
      const targetSem = semesterParam ?? Number(selectedSemester)
      if (!targetTaId) return

      const seq = ++loadSeqRef.current
      setLoading(true)
      try {
        await flushAllPending()
        const [res, santriMap] = await Promise.all([
          getJuaraUmum(targetSem, targetTaId),
          getSantriByKelas(targetTaId),
        ])
        if (seq !== loadSeqRef.current) return

        if (res.error) {
          toast.error(res.error)
          setRows([])
          return
        }

        const mapped: EditRow[] = res.rows.map(r => ({
          rank: r.rank,
          sumber: r.sumber,
          riwayat_pendidikan_id: r.riwayat_pendidikan_id,
          hadSavedSlot: Boolean(r.riwayat_pendidikan_id),
          kelas_id: r.kelas_id,
          kelas_nama: r.kelas_nama,
          tahun_ajaran_id: r.tahun_ajaran_id,
          tahun_ajaran: r.tahun_ajaran,
          marhalah_nama: r.marhalah_nama,
          marhalah_urutan: r.marhalah_urutan,
          wali_kelas: r.wali_kelas,
          santri_nama: r.santri_nama,
          nis: r.nis,
          asrama: r.asrama,
          kamar: r.kamar,
          jumlah: r.jumlah !== null ? String(r.jumlah) : '',
          rata: r.rata !== null ? String(r.rata) : '',
        }))

        loadedContextRef.current = { taId: res.tahunAjaranId ?? targetTaId, semester: targetSem }
        setLoadedTahunAjaranNama(res.tahunAjaranNama)
        setLoadedSemester(targetSem)
        setRows(mapped)
        setSantriByKelas(santriMap)
        setRowStatus({})
        setRecalcKelas('all')
        setRecalcFailures([])
        setImportErrors([])
      } catch (err: unknown) {
        if (seq === loadSeqRef.current) {
          toast.error(getErrorMessage(err, 'Gagal memuat data kejuaraan.'))
        }
      } finally {
        if (seq === loadSeqRef.current) setLoading(false)
      }
    },
    [selectedTA, selectedSemester, flushAllPending]
  )

  useEffect(() => {
    getTahunAjaranListForRanking()
      .then(list => {
        setTahunAjaranList(list)
        const aktif = list.find(t => t.is_active === 1) ?? list[0]
        if (aktif) {
          setSelectedTA(aktif.id)
          setLoadedTahunAjaranNama(aktif.nama)
        }
      })
      .catch(err => {
        toast.error(getErrorMessage(err, 'Gagal memuat daftar tahun ajaran.'))
      })
  }, [])

  useEffect(() => {
    if (!selectedTA) return
    void loadData(selectedTA, Number(selectedSemester))
  }, [selectedTA, selectedSemester, loadData])

  useEffect(() => {
    const timers = autosaveTimersRef.current
    return () => {
      for (const t of timers.values()) clearTimeout(t)
    }
  }, [])

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasAnyPending()) {
        e.preventDefault()
        e.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [hasAnyPending])

  const patchRowBySlot = (kelasId: string, rank: KejuaraanRank, patch: Partial<EditRow>) => {
    setRows(prev =>
      prev.map(r => (r.kelas_id === kelasId && r.rank === rank ? { ...r, ...patch } : r))
    )
  }

  const handlePickSantri = (row: EditRow, namaInput: string) => {
    const activeSem = loadedContextRef.current.semester
    const key = slotKeyOf(activeSem, row.kelas_id, row.rank)
    const list = santriByKelas[row.kelas_id] || []
    const trimmed = namaInput.trim()

    if (!trimmed) {
      clearSlotTimer(key)
      pendingSlotsRef.current.delete(key)
      patchRowBySlot(row.kelas_id, row.rank, {
        santri_nama: '',
        nis: '',
        asrama: '',
        kamar: '',
        riwayat_pendidikan_id: null,
        jumlah: '',
        rata: '',
        sumber: null,
      })
      setRowStatus(s => {
        const next = { ...s }
        delete next[key]
        return next
      })
      return
    }

    const found = list.find(s => s.nama.trim().toLowerCase() === trimmed.toLowerCase())
    if (found) {
      const duplicateRow = rows.find(
        r =>
          r.kelas_id === row.kelas_id &&
          r.rank !== row.rank &&
          r.riwayat_pendidikan_id === found.rp_id
      )
      if (duplicateRow) {
        toast.warning(
          `${found.nama} sudah terpilih sebagai Juara ${duplicateRow.rank} di kelas ${row.kelas_nama}.`
        )
        return
      }

      const nextRow: EditRow = {
        ...row,
        santri_nama: found.nama,
        nis: found.nis,
        asrama: found.asrama,
        kamar: found.kamar,
        riwayat_pendidikan_id: found.rp_id,
      }
      patchRowBySlot(row.kelas_id, row.rank, {
        santri_nama: found.nama,
        nis: found.nis,
        asrama: found.asrama,
        kamar: found.kamar,
        riwayat_pendidikan_id: found.rp_id,
      })
      // Langsung simpan saat memilih santri valid dari daftar
      scheduleSlotAutosave(key, activeSem, nextRow, 0)
    } else {
      clearSlotTimer(key)
      pendingSlotsRef.current.delete(key)
      patchRowBySlot(row.kelas_id, row.rank, {
        santri_nama: namaInput,
        nis: '',
        asrama: '',
        kamar: '',
        riwayat_pendidikan_id: null,
      })
      setRowStatus(s => {
        const next = { ...s }
        delete next[key]
        return next
      })
    }
  }

  const handleClearSlot = async (row: EditRow, askConfirm = false) => {
    const activeSem = loadedContextRef.current.semester
    const key = slotKeyOf(activeSem, row.kelas_id, row.rank)
    if (askConfirm && row.santri_nama.trim()) {
      const ok = await confirm(
        `Kosongkan posisi Juara ${row.rank} kelas ${row.kelas_nama} (${row.santri_nama})?`,
        {
          title: 'Kosongkan Slot Juara',
          confirmLabel: 'Ya, Kosongkan',
          variant: 'warning',
        }
      )
      if (!ok) return
    }

    clearSlotTimer(key)
    pendingSlotsRef.current.delete(key)

    if (!row.hadSavedSlot) {
      patchRowBySlot(row.kelas_id, row.rank, {
        santri_nama: '',
        nis: '',
        asrama: '',
        kamar: '',
        riwayat_pendidikan_id: null,
        sumber: null,
        jumlah: '',
        rata: '',
      })
      setRowStatus(s => {
        const next = { ...s }
        delete next[key]
        return next
      })
      return
    }

    setRowStatus(s => ({ ...s, [key]: 'saving' }))
    try {
      const res = await clearKejuaraanSlot(activeSem, row.kelas_id, row.rank)
      if (res?.error) {
        setRowStatus(s => ({ ...s, [key]: 'error' }))
        toast.error(res.error)
        return
      }
      patchRowBySlot(row.kelas_id, row.rank, {
        santri_nama: '',
        nis: '',
        asrama: '',
        kamar: '',
        riwayat_pendidikan_id: null,
        hadSavedSlot: false,
        sumber: null,
        jumlah: '',
        rata: '',
      })
      setRowStatus(s => {
        const next = { ...s }
        delete next[key]
        return next
      })
      toast.success(`Slot Juara ${row.rank} kelas ${row.kelas_nama} dikosongkan.`)
    } catch (err: unknown) {
      setRowStatus(s => ({ ...s, [key]: 'error' }))
      toast.error(getErrorMessage(err, 'Gagal mengosongkan slot juara.'))
    }
  }

  const handleSantriInputBlur = (row: EditRow) => {
    if (!row.riwayat_pendidikan_id && !row.santri_nama.trim() && row.hadSavedSlot) {
      void handleClearSlot(row, false)
    }
  }

  const handleUpdateNumericField = (
    row: EditRow,
    field: 'jumlah' | 'rata',
    rawValue: string
  ) => {
    const clean = sanitizeDecimalInput(rawValue)
    const activeSem = loadedContextRef.current.semester
    const key = slotKeyOf(activeSem, row.kelas_id, row.rank)
    const nextRow: EditRow = { ...row, [field]: clean }
    patchRowBySlot(row.kelas_id, row.rank, { [field]: clean })
    if (nextRow.riwayat_pendidikan_id) {
      scheduleSlotAutosave(key, activeSem, nextRow, AUTOSAVE_DELAY_MS)
    }
  }

  const handleNumericBlur = (row: EditRow) => {
    const activeSem = loadedContextRef.current.semester
    const key = slotKeyOf(activeSem, row.kelas_id, row.rank)
    if (pendingSlotsRef.current.has(key)) {
      void flushSlot(key)
    }
  }

  // ── Export Handlers ──
  const handleExportMailMerge = async () => {
    const filled = numericExportRows.filter(r => r.santri_nama.trim())
    if (!filled.length) {
      toast.warning('Belum ada nama juara untuk diexport ke Mail Merge.')
      return
    }
    setIsExporting(true)
    const toastId = toast.loading('Menyiapkan file Excel Mail Merge (3 sheet Juara)…')
    try {
      const ok = await flushAllPending()
      if (!ok) {
        toast.error('Periksa input yang gagal disimpan sebelum export.', { id: toastId })
        return
      }
      await exportMailMergeKejuaraanExcel({
        semester: loadedSemester,
        tahunAjaranNama: loadedTahunAjaranNama,
        rows: numericExportRows,
      })
      toast.success('File Excel Mail Merge berhasil diunduh.', { id: toastId })
    } catch (err: unknown) {
      console.error('[kejuaraan] export mail merge gagal:', err)
      toast.error(getErrorMessage(err, 'Gagal membuat file Excel Mail Merge.'), { id: toastId })
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportLampiranExcel = async () => {
    if (!rows.length) {
      toast.warning('Belum ada data kejuaraan untuk diexport.')
      return
    }
    setIsExporting(true)
    const toastId = toast.loading('Menyiapkan file Excel Lampiran SK…')
    try {
      const ok = await flushAllPending()
      if (!ok) {
        toast.error('Periksa input yang gagal disimpan sebelum export.', { id: toastId })
        return
      }
      await exportLampiranSkExcel({
        semester: loadedSemester,
        tahunAjaranNama: loadedTahunAjaranNama,
        rows: numericExportRows,
        orientation,
      })
      toast.success('File Excel Lampiran SK berhasil diunduh.', { id: toastId })
    } catch (err: unknown) {
      console.error('[kejuaraan] export lampiran sk gagal:', err)
      toast.error(getErrorMessage(err, 'Gagal membuat Excel Lampiran SK.'), { id: toastId })
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportPdf = async () => {
    if (!rows.length) {
      toast.warning('Belum ada data kejuaraan untuk dicetak.')
      return
    }
    setIsExporting(true)
    const toastId = toast.loading('Menyiapkan PDF Lampiran SK Kejuaraan…')
    try {
      const ok = await flushAllPending()
      if (!ok) {
        toast.error('Periksa input yang gagal disimpan sebelum export PDF.', { id: toastId })
        return
      }
      await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)))

      try {
        await downloadPdfFromHtml({
          contentRef: pdfRef,
          documentTitle: docTitleBase,
          filename: docTitleBase,
          pageStyle,
          pdfOptions: {
            printBackground: true,
            preferCSSPageSize: true,
          },
        })
        toast.success('File PDF Lampiran SK berhasil diunduh.', { id: toastId })
      } catch (pdfErr: unknown) {
        const msg = getErrorMessage(pdfErr, '')
        if (/Konfigurasi Cloudflare Browser Run/i.test(msg) || /fetch/i.test(msg)) {
          toast.info('Membuka dialog cetak PDF dari browser.', { id: toastId })
          handlePrintPdfView()
        } else {
          throw pdfErr
        }
      }
    } catch (err: unknown) {
      console.error('[kejuaraan] export pdf gagal:', err)
      toast.error(getErrorMessage(err, 'Gagal membuat PDF Lampiran SK.'), { id: toastId })
    } finally {
      setIsExporting(false)
    }
  }

  const handleDirectPrint = async () => {
    if (!rows.length) return
    const ok = await flushAllPending()
    if (!ok) {
      toast.error('Selesaikan input yang gagal disimpan sebelum mencetak.')
      return
    }
    await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)))
    handlePrintPdfView()
  }

  // ── Import Excel Handlers ──
  const executeImportCommit = async (
    itemsToSave: ImportKejuaraanParsedItem[],
    allowUpdate: boolean,
    existingToastId?: string | number
  ) => {
    const activeTaId = loadedContextRef.current.taId ?? selectedTA
    const activeSem = loadedContextRef.current.semester
    setImporting(true)
    setConfirmImportOpen(false)
    const toastId =
      existingToastId !== undefined
        ? toast.loading('Menyimpan hasil import kejuaraan…', { id: existingToastId })
        : toast.loading('Menyimpan hasil import kejuaraan…')
    try {
      const res = await importKejuaraan(activeSem, activeTaId, itemsToSave, { allowUpdate })
      if ('error' in res && res.error) {
        if ('errors' in res && Array.isArray(res.errors)) setImportErrors(res.errors)
        toast.error(res.error, { id: toastId })
        return
      }
      if ('needsConfirmation' in res && res.needsConfirmation) {
        setImportItems(itemsToSave)
        setImportDiff(res.diff)
        setConfirmImportOpen(true)
        toast.info('Ada perubahan pemenang juara. Konfirmasi terlebih dahulu.', { id: toastId })
        return
      }
      if ('success' in res && res.success) {
        setImportItems([])
        setImportDiff(null)
        setImportErrors([])
        toast.success(
          `Import selesai: ${res.inserted} baru, ${res.updated} diperbarui, ${res.sama} sama, ${res.kosong} kosong.`,
          { id: toastId }
        )
        await loadData(activeTaId, activeSem)
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal menyimpan hasil import Excel.'), { id: toastId })
    } finally {
      setImporting(false)
    }
  }

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const activeTaId = loadedContextRef.current.taId ?? selectedTA
    const activeSem = loadedContextRef.current.semester
    if (!activeTaId) {
      toast.warning('Pilih tahun ajaran terlebih dahulu.')
      return
    }

    setImporting(true)
    setImportErrors([])
    const toastId = toast.loading('Membaca & memvalidasi file Excel kejuaraan…')
    try {
      await flushAllPending()
      const XLSX = await import('xlsx')
      const buf = await file.arrayBuffer()
      const wb = XLSX.read(buf, { type: 'array' })

      const items: ImportKejuaraanParsedItem[] = []
      for (const sheetName of wb.SheetNames) {
        const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], {
          defval: '',
        })
        json.forEach((rawRow, rowIdx) => {
          const kelasNama = String(
            findCellInRow(rawRow, ['Kelas', 'Tingkat / Kelas'])
          ).trim()
          const rankVal = Number(findCellInRow(rawRow, ['Ranking', 'Juara']))
          const santriNama = String(
            findCellInRow(rawRow, ['Nama Santri', 'Nama'])
          ).trim()
          const nis = String(findCellInRow(rawRow, ['NIS'])).trim()
          if (!kelasNama && !rankVal && !santriNama && !nis) return
          items.push({
            baris: rowIdx + 2,
            sheet: sheetName,
            kelas_nama: kelasNama,
            ranking_kelas: rankVal,
            santri_nama: santriNama,
            nis,
          })
        })
      }

      if (!items.length) {
        toast.error('File tidak berisi data valid. Gunakan file hasil Export Mail Merge.', {
          id: toastId,
        })
        return
      }

      const preview = await previewImportKejuaraan(activeSem, activeTaId, items)
      if (preview.error || !preview.diff) {
        toast.error(preview.error || 'Gagal memvalidasi file import.', { id: toastId })
        return
      }

      if (preview.diff.errors.length > 0) {
        setImportErrors(preview.diff.errors)
        toast.error(
          `Ditemukan ${preview.diff.errors.length} kesalahan validasi pada file Excel.`,
          { id: toastId }
        )
        return
      }

      if (preview.diff.inserts.length === 0 && preview.diff.updates.length === 0) {
        toast.info(
          `Tidak ada perubahan (${preview.diff.unchangedCount} sama, ${preview.diff.skippedEmptyCount} kosong diabaikan).`,
          { id: toastId }
        )
        return
      }

      if (preview.diff.updates.length > 0) {
        setImportItems(items)
        setImportDiff(preview.diff)
        setConfirmImportOpen(true)
        toast.info(
          `Terdeteksi ${preview.diff.updates.length} pemenang juara yang berubah. Periksa konfirmasi.`,
          { id: toastId }
        )
        return
      }

      await executeImportCommit(items, false, toastId)
    } catch (err: unknown) {
      console.error('[kejuaraan] import excel gagal:', err)
      toast.error('Gagal membaca file Excel. Pastikan berformat .xlsx / .xls yang valid.', {
        id: toastId,
      })
    } finally {
      setImporting(false)
    }
  }

  // ── Hitung Ulang Handler ──
  const handleRecalc = async () => {
    const activeTaId = loadedContextRef.current.taId ?? selectedTA
    const activeSem = loadedContextRef.current.semester
    if (!activeTaId) return

    const isAll = recalcKelas === 'all'
    const label = isAll
      ? `SEMUA kelas TA ${loadedTahunAjaranNama}`
      : kelasOptions.find(k => k.id === recalcKelas)?.nama || 'kelas terpilih'

    const ok = await confirm(
      `Hitung ulang ranking ${label} (Semester ${activeSem === 2 ? 'Genap' : 'Ganjil'}) dari input nilai guru?\n\nIni MENIMPA data juara yang sudah difinalkan sekpen dengan hasil hitungan guru terbaru.`,
      {
        title: 'Hitung Ulang Ranking dari Nilai Guru',
        confirmLabel: 'Ya, Hitung Ulang',
        variant: 'warning',
      }
    )
    if (!ok) return

    setRecalcing(true)
    setRecalcFailures([])
    setRecalcProgress({ done: 0, total: 0 })
    const toastId = toast.loading('Mempersiapkan hitung ulang nilai guru…')

    try {
      await flushAllPending()
      const targets = isAll
        ? await getRecalcKelasList(activeTaId)
        : [{ id: recalcKelas, nama: label }]

      if (!targets.length) {
        toast.warning('Tidak ada kelas aktif pada tahun ajaran ini.', { id: toastId })
        return
      }

      setRecalcProgress({ done: 0, total: targets.length })
      let totalSantri = 0
      let succeeded = 0
      const failures: RecalcFailure[] = []

      for (let i = 0; i < targets.length; i++) {
        const t = targets[i]
        try {
          const res = await recalcKejuaraanKelas(activeSem, t.id)
          if ('error' in res && res.error) {
            failures.push({ kelasId: t.id, kelasNama: t.nama, error: res.error })
          } else {
            succeeded += 1
            totalSantri += res.santriDihitung || 0
          }
        } catch (err: unknown) {
          failures.push({
            kelasId: t.id,
            kelasNama: t.nama,
            error: getErrorMessage(err, 'Gagal terhubung ke server.'),
          })
        }
        setRecalcProgress({ done: i + 1, total: targets.length })
      }

      setRecalcFailures(failures)
      await loadData(activeTaId, activeSem)

      if (failures.length > 0) {
        toast.warning(
          `Selesai: ${succeeded} kelas dihitung (${totalSantri} santri), ${failures.length} kelas dilewati/gagal.`,
          { id: toastId }
        )
      } else {
        toast.success(
          `Selesai! ${succeeded} kelas dan ${totalSantri} santri berhasil dihitung ulang.`,
          { id: toastId }
        )
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal melakukan hitung ulang.'), { id: toastId })
    } finally {
      setRecalcing(false)
    }
  }

  // Group rows per kelas_id (bukan kelas_nama, agar aman bila nama kelas identik)
  const groupedClasses = useMemo(() => {
    const groups: {
      kelas_id: string
      kelas_nama: string
      wali_kelas: string
      classIndex: number
      items: EditRow[]
    }[] = []
    const byId = new Map<string, number>()

    for (const item of rows) {
      let idx = byId.get(item.kelas_id)
      if (idx === undefined) {
        idx = groups.length
        byId.set(item.kelas_id, idx)
        groups.push({
          kelas_id: item.kelas_id,
          kelas_nama: item.kelas_nama,
          wali_kelas: item.wali_kelas,
          classIndex: idx + 1,
          items: [],
        })
      }
      groups[idx].items.push(item)
    }
    return groups
  }, [rows])

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-24">
      <DashboardPageHeader
        title="Kejuaraan & Prestasi"
        description="Rekapitulasi juara 1, 2, dan 3 seluruh kelas untuk Mail Merge piagam dan lampiran pembacaan SK (khusus Admin & Sekpen)."
        className="border-b pb-4"
      />

      {/* Filter & Actions Bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:flex-row lg:items-end">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:flex lg:items-end">
          <div className="w-full sm:w-48">
            <label className="mb-1 flex items-center gap-1 text-xs font-bold uppercase text-slate-500">
              <CalendarDays className="h-3.5 w-3.5" /> Tahun Ajaran
            </label>
            <select
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 font-medium outline-none focus:ring-2 focus:ring-indigo-500"
              value={selectedTA ?? ''}
              onChange={e => setSelectedTA(Number(e.target.value))}
            >
              {tahunAjaranList.map(ta => (
                <option key={ta.id} value={ta.id}>
                  {ta.nama}
                  {ta.is_active ? ' (Aktif)' : ''}
                </option>
              ))}
            </select>
          </div>

          <div className="w-full sm:w-48">
            <label className="mb-1 block text-xs font-bold uppercase text-slate-500">
              Semester EHB
            </label>
            <select
              className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 font-medium outline-none focus:ring-2 focus:ring-indigo-500"
              value={selectedSemester}
              onChange={e => setSelectedSemester(e.target.value)}
            >
              <option value="1">Semester Ganjil (1)</option>
              <option value="2">Semester Genap (2)</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 lg:ml-auto">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading || !selectedTA}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            className="hidden"
            onChange={handleImportFile}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={importing || !selectedTA}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-violet-700 disabled:opacity-50"
          >
            {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            Import Excel
          </button>

          {rows.length > 0 && (
            <ExportMenuButton
              disabled={isExporting || recalcing}
              isExporting={isExporting}
              onExportMailMerge={() => void handleExportMailMerge()}
              onExportLampiranExcel={() => void handleExportLampiranExcel()}
              onExportPdf={() => void handleExportPdf()}
              onDirectPrint={() => void handleDirectPrint()}
            />
          )}
        </div>
      </div>

      {/* Validation Errors Card from Excel Import */}
      {importErrors.length > 0 && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <div className="mb-2 flex items-center justify-between gap-2 font-bold">
            <span className="inline-flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-600" />
              Validasi Import Excel ({importErrors.length} masalah)
            </span>
            <button
              type="button"
              onClick={() => setImportErrors([])}
              className="rounded-lg p-1 text-rose-600 hover:bg-rose-100"
              aria-label="Tutup error import"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            {importErrors.slice(0, 10).map((err, i) => (
              <li key={i}>{err}</li>
            ))}
          </ul>
          {importErrors.length > 10 && (
            <p className="mt-2 text-xs font-semibold">
              … dan {importErrors.length - 10} error lainnya.
            </p>
          )}
        </div>
      )}

      {/* Recalc Bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-sm sm:flex-row sm:items-end">
        <div className="flex-1">
          <label className="mb-1 block text-xs font-bold uppercase text-amber-800">
            Hitung Ulang dari Nilai Guru ({loadedTahunAjaranNama})
          </label>
          <p className="mb-2 text-xs text-amber-800/85">
            Menghitung ulang ranking memakai aturan Leger terbaru (pembagi = seluruh kitab aktif kelas di Pembagian Kitab Guru) dan menggantikan hasil juara pada kelas terpilih.
          </p>
          <select
            className="h-11 w-full rounded-xl border border-amber-300 bg-white px-3 font-medium outline-none focus:ring-2 focus:ring-amber-500 sm:w-72"
            value={recalcKelas}
            onChange={e => setRecalcKelas(e.target.value)}
          >
            <option value="all">Semua Kelas TA Ini</option>
            {kelasOptions.map(k => (
              <option key={k.id} value={k.id}>
                {k.nama}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => void handleRecalc()}
          disabled={recalcing || !selectedTA}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-amber-600 px-5 text-sm font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50"
        >
          {recalcing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          {recalcing && recalcProgress.total > 0
            ? `Menghitung ${recalcProgress.done}/${recalcProgress.total}…`
            : 'Hitung Ulang'}
        </button>
      </div>

      {/* Recalc Failures Banner */}
      {recalcFailures.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <div className="mb-2 flex items-center justify-between gap-2 font-bold">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              {recalcFailures.length} Kelas Tidak Dapat Dihitung Ulang
            </span>
            <button
              type="button"
              onClick={() => setRecalcFailures([])}
              className="rounded-lg p-1 text-amber-700 hover:bg-amber-100"
              aria-label="Tutup peringatan hitung ulang"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            {recalcFailures.map(f => (
              <li key={f.kelasId}>
                <span className="font-bold">{f.kelasNama}:</span> {f.error}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Preview & Editable Table */}
      {loading ? (
        <div className="rounded-3xl border border-slate-100 bg-white py-20 text-center shadow-sm">
          <Loader2 className="mx-auto mb-3 h-10 w-10 animate-spin text-indigo-500" />
          <p className="font-medium text-slate-500">Memindai data juara…</p>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-slate-200 bg-slate-50 py-20 text-center">
          <Trophy className="mx-auto mb-3 h-14 w-14 text-slate-300" />
          <h3 className="text-lg font-bold text-slate-600">
            Belum ada kelas aktif untuk tahun ajaran ini.
          </h3>
          <p className="text-sm text-slate-500">
            Pilih Tahun Ajaran dan Semester di atas untuk melihat atau mengisi daftar kejuaraan.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-300 bg-slate-200 p-4 shadow-inner md:p-8">
          <div className="mb-4 flex flex-wrap items-center justify-center gap-2">
            <span className="rounded-full border border-blue-200 bg-blue-100 px-3 py-1 text-xs font-bold uppercase tracking-widest text-blue-800">
              Preview Dokumen Cetak
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-100 px-3 py-1 text-xs font-bold uppercase tracking-widest text-amber-800">
              <Pencil className="h-3 w-3" /> Bisa Diedit
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-widest text-emerald-800">
              <Check className="h-3 w-3" /> Auto-Simpan
            </span>
            <div className="inline-flex overflow-hidden rounded-full border border-slate-300 bg-white text-xs font-bold">
              <button
                type="button"
                onClick={() => setOrientation('landscape')}
                className={`px-3 py-1 transition-colors ${
                  orientation === 'landscape'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Landscape F4
              </button>
              <button
                type="button"
                onClick={() => setOrientation('portrait')}
                className={`px-3 py-1 transition-colors ${
                  orientation === 'portrait'
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Portrait F4
              </button>
            </div>
          </div>

          <div
            className="mx-auto bg-white text-black shadow-xl"
            style={{
              width: paper.w,
              minHeight: paper.h,
              padding: '10mm',
              fontFamily: 'Arial, Helvetica, sans-serif',
              fontSize: '11pt',
            }}
          >
            <div className="mb-6 text-center">
              <h2 className="font-bold uppercase tracking-wide underline">
                LAMPIRAN KEPUTUSAN KEJUARAAN EHB
              </h2>
              <p className="mt-1 font-bold uppercase">
                SEMESTER {loadedSemester === 2 ? 'GENAP' : 'GANJIL'} TAHUN AJARAN {loadedTahunAjaranNama}
              </p>
            </div>

            <table className="w-full border-collapse border border-black tabular-nums">
              <thead>
                <tr className="bg-slate-100">
                  <th className="w-[5%] border border-black p-2 text-center">No</th>
                  <th className="w-[20%] border border-black p-2 text-center">Tingkat / Kelas</th>
                  <th className="w-[6%] border border-black p-2 text-center">Juara</th>
                  <th className="w-auto border border-black p-2">Nama Santri</th>
                  <th className="w-[14%] border border-black p-2 text-center">Asrama / Kamar</th>
                  <th className="w-[9%] border border-black p-2 text-center">Jml Nilai</th>
                  <th className="w-[9%] border border-black p-2 text-center">Rata-rata</th>
                </tr>
              </thead>
              <tbody>
                {groupedClasses.map(group => {
                  const datalistId = `santri-opt-${group.kelas_id}`
                  const classStudents = santriByKelas[group.kelas_id] || []

                  return group.items.map((item, itemIdx) => {
                    const key = slotKeyOf(loadedSemester, item.kelas_id, item.rank)
                    const status = rowStatus[key]
                    const isFirst = itemIdx === 0
                    const asramaKamar = formatAsramaKamar(item.asrama, item.kamar)

                    return (
                      <tr key={key}>
                        {isFirst && (
                          <td
                            rowSpan={group.items.length}
                            className="border border-black p-2 text-center align-top"
                          >
                            {group.classIndex}
                            <datalist id={datalistId}>
                              {classStudents.map(s => (
                                <option key={s.rp_id} value={s.nama} />
                              ))}
                            </datalist>
                          </td>
                        )}
                        {isFirst && (
                          <td
                            rowSpan={group.items.length}
                            className="border border-black p-2 text-center align-top whitespace-nowrap"
                          >
                            <div className="font-semibold">{group.kelas_nama}</div>
                            <div className="mt-1 text-[9pt] capitalize text-slate-700">
                              {group.wali_kelas}
                            </div>
                          </td>
                        )}

                        <td className="border border-black p-2 text-center font-semibold">
                          <div>{item.rank}</div>
                          {item.sumber === 'sekpen' && (
                            <span className="mt-0.5 block text-[8pt] font-bold text-emerald-700">
                              final
                            </span>
                          )}
                          {item.sumber === 'guru' && (
                            <span className="mt-0.5 block text-[8pt] font-normal text-slate-400">
                              guru
                            </span>
                          )}
                        </td>

                        <td className="border border-black p-1">
                          <div className="flex items-center gap-1">
                            <input
                              type="text"
                              list={datalistId}
                              className="flex-1 rounded border border-slate-200 bg-amber-50/40 px-2 py-1 uppercase outline-none focus:ring-1 focus:ring-indigo-400"
                              value={item.santri_nama}
                              placeholder="Ketik / pilih nama…"
                              aria-label={`Juara ${item.rank} ${item.kelas_nama}`}
                              onChange={e => handlePickSantri(item, e.target.value)}
                              onBlur={() => handleSantriInputBlur(item)}
                            />
                            {(item.santri_nama || item.hadSavedSlot) && (
                              <button
                                type="button"
                                onClick={() => void handleClearSlot(item, true)}
                                title="Kosongkan slot juara ini"
                                aria-label={`Kosongkan Juara ${item.rank} ${item.kelas_nama}`}
                                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <span className="flex w-4 shrink-0 items-center justify-center">
                              {status === 'saving' && (
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" />
                              )}
                              {status === 'saved' && (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              )}
                              {status === 'error' && (
                                <AlertCircle className="h-3.5 w-3.5 text-rose-500" />
                              )}
                            </span>
                          </div>
                        </td>

                        <td className="border border-black p-2 text-center whitespace-nowrap">
                          {asramaKamar}
                        </td>

                        <td className="border border-black p-1 text-center">
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={!item.riwayat_pendidikan_id}
                            className="w-full rounded border border-slate-200 bg-amber-50/40 px-1 py-1 text-center outline-none focus:ring-1 focus:ring-indigo-400 disabled:bg-slate-50 disabled:text-slate-400"
                            value={item.jumlah}
                            placeholder="-"
                            aria-label={`Jumlah nilai Juara ${item.rank} ${item.kelas_nama}`}
                            onChange={e =>
                              handleUpdateNumericField(item, 'jumlah', e.target.value)
                            }
                            onBlur={() => handleNumericBlur(item)}
                          />
                        </td>

                        <td className="border border-black p-1 text-center">
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={!item.riwayat_pendidikan_id}
                            className="w-full rounded border border-slate-200 bg-amber-50/40 px-1 py-1 text-center outline-none focus:ring-1 focus:ring-indigo-400 disabled:bg-slate-50 disabled:text-slate-400"
                            value={item.rata}
                            placeholder="-"
                            aria-label={`Rata-rata Juara ${item.rank} ${item.kelas_nama}`}
                            onChange={e =>
                              handleUpdateNumericField(item, 'rata', e.target.value)
                            }
                            onBlur={() => handleNumericBlur(item)}
                          />
                        </td>
                      </tr>
                    )
                  })
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Off-screen Printable Lampiran SK (clean wrapped text, no <input>) */}
      {rows.length > 0 && (
        <div className="fixed -left-[10000px] top-0 print:static print:left-0">
          <LampiranSkPdfView
            ref={pdfRef}
            semester={loadedSemester}
            tahunAjaranNama={loadedTahunAjaranNama}
            rows={numericExportRows}
            orientation={orientation}
          />
        </div>
      )}

      {/* Native <dialog> Confirmation Modal for Import Overwrites */}
      <ImportKejuaraanConfirmDialog
        open={confirmImportOpen}
        diff={importDiff}
        saving={importing}
        onCancel={() => setConfirmImportOpen(false)}
        onConfirm={() => void executeImportCommit(importItems, true)}
      />
    </div>
  )
}

function ExportMenuButton({
  disabled,
  isExporting,
  onExportMailMerge,
  onExportLampiranExcel,
  onExportPdf,
  onDirectPrint,
}: {
  disabled: boolean
  isExporting: boolean
  onExportMailMerge: () => void
  onExportLampiranExcel: () => void
  onExportPdf: () => void
  onDirectPrint: () => void
}) {
  const triggerId = useId()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const focusItem = (index: number) => {
    const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[]
    if (!items.length) return
    const nextIdx = (index + items.length) % items.length
    items[nextIdx]?.focus()
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        id={triggerId}
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault()
            setOpen(true)
            requestAnimationFrame(() => focusItem(0))
          }
        }}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
      >
        {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        Export &amp; Cetak
        <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="menu"
          aria-labelledby={triggerId}
          onKeyDown={e => {
            const items = itemRefs.current.filter(Boolean) as HTMLButtonElement[]
            const current = items.indexOf(document.activeElement as HTMLButtonElement)
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              focusItem(current < 0 ? 0 : current + 1)
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              focusItem(current < 0 ? items.length - 1 : current - 1)
            } else if (e.key === 'Home') {
              e.preventDefault()
              focusItem(0)
            } else if (e.key === 'End') {
              e.preventDefault()
              focusItem(items.length - 1)
            } else if (e.key === 'Tab') {
              setOpen(false)
            }
          }}
          className="absolute right-0 top-full z-40 mt-1.5 w-72 origin-top-right overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          <button
            ref={el => { itemRefs.current[0] = el }}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onExportMailMerge()
            }}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-emerald-50 focus:bg-emerald-50 focus:outline-none"
          >
            <div className="mt-0.5 rounded-lg bg-emerald-100 p-1.5 text-emerald-700">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-800">Mail Merge Piagam (.xlsx)</div>
              <div className="text-[11px] text-slate-500">
                3 sheet Juara 1–3 dengan kolom Nomor &amp; NIS
              </div>
            </div>
          </button>

          <button
            ref={el => { itemRefs.current[1] = el }}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onExportLampiranExcel()
            }}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-blue-50 focus:bg-blue-50 focus:outline-none"
          >
            <div className="mt-0.5 rounded-lg bg-blue-100 p-1.5 text-blue-700">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-800">Lampiran SK (.xlsx)</div>
              <div className="text-[11px] text-slate-500">
                Tabel terformat untuk pembacaan SK &amp; arsip
              </div>
            </div>
          </button>

          <button
            ref={el => { itemRefs.current[2] = el }}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onExportPdf()
            }}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-rose-50 focus:bg-rose-50 focus:outline-none"
          >
            <div className="mt-0.5 rounded-lg bg-rose-100 p-1.5 text-rose-700">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-800">Export PDF Lampiran SK (.pdf)</div>
              <div className="text-[11px] text-slate-500">
                Unduh file PDF F4 rapi sesuai orientasi terpilih
              </div>
            </div>
          </button>

          <button
            ref={el => { itemRefs.current[3] = el }}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onDirectPrint()
            }}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-slate-100 focus:bg-slate-100 focus:outline-none"
          >
            <div className="mt-0.5 rounded-lg bg-slate-200 p-1.5 text-slate-700">
              <Printer className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-800">Cetak Langsung (Print)</div>
              <div className="text-[11px] text-slate-500">
                Buka dialog cetak browser kertas F4
              </div>
            </div>
          </button>
        </div>
      )}
    </div>
  )
}

function ImportKejuaraanConfirmDialog({
  open,
  diff,
  saving,
  onCancel,
  onConfirm,
}: {
  open: boolean
  diff: ImportKejuaraanDiffResult | null
  saving: boolean
  onCancel: () => void
  onConfirm: () => void
}) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const pressedOutsideRef = useRef(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open) {
      if (!dialog.open) dialog.showModal()
    } else if (dialog.open) {
      dialog.close()
    }
  }, [open])

  const isOutside = (e: React.PointerEvent<HTMLDialogElement>, dialog: HTMLDialogElement) => {
    const r = dialog.getBoundingClientRect()
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
  }

  const updates = diff?.updates ?? []
  const insertsCount = diff?.inserts?.length ?? 0

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={e => {
        e.preventDefault()
        if (!saving) onCancel()
      }}
      onPointerDown={e => {
        const dialog = dialogRef.current
        if (!dialog) return
        pressedOutsideRef.current = isOutside(e, dialog)
      }}
      onPointerUp={e => {
        const dialog = dialogRef.current
        if (!dialog || saving) return
        if (pressedOutsideRef.current && isOutside(e, dialog)) {
          onCancel()
        }
        pressedOutsideRef.current = false
      }}
      className="m-auto max-h-[88dvh] w-[calc(100%-2rem)] max-w-2xl overflow-hidden rounded-2xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-900/50"
    >
      <div className="flex items-start justify-between gap-3 border-b bg-amber-50 px-5 py-4">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 rounded-xl bg-amber-100 p-2 text-amber-700">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <h1 id={titleId} className="text-base font-bold text-slate-900">
              Konfirmasi Perubahan Pemenang Kejuaraan
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Ditemukan <span className="font-bold text-amber-800">{updates.length} posisi juara berubah</span>
              {insertsCount > 0 ? ` dan ${insertsCount} posisi baru` : ''}. Pemenang sebelumnya pada posisi tersebut akan digantikan.
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={onCancel}
          aria-label="Tutup dialog konfirmasi"
          className="rounded-lg p-1.5 text-slate-500 hover:bg-white hover:text-slate-700 disabled:opacity-50"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-[52dvh] overflow-y-auto p-5">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-slate-100 text-slate-700">
            <tr>
              <th className="border-b px-3 py-2 text-left">Kelas</th>
              <th className="border-b px-3 py-2 text-center">Juara</th>
              <th className="border-b px-3 py-2 text-left">Sebelumnya</th>
              <th className="border-b px-3 py-2 text-left">Menjadi</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {updates.slice(0, 50).map((u, idx) => (
              <tr key={idx}>
                <td className="px-3 py-2 font-semibold text-slate-800">{u.kelas_nama}</td>
                <td className="px-3 py-2 text-center font-bold text-slate-700">{u.ranking_kelas}</td>
                <td className="px-3 py-2 text-slate-500">{u.old_santri_nama || '-'}</td>
                <td className="px-3 py-2 font-bold text-amber-800">{u.new_santri_nama}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {updates.length > 50 && (
          <p className="mt-3 text-center text-xs text-slate-500">
            … dan {updates.length - 50} perubahan lainnya.
          </p>
        )}
      </div>

      <div className="flex flex-wrap justify-end gap-2 border-t bg-slate-50 px-5 py-4">
        <button
          type="button"
          autoFocus
          disabled={saving}
          onClick={onCancel}
          className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
        >
          Batal
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={onConfirm}
          className="inline-flex items-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Ya, Ganti &amp; Simpan
        </button>
      </div>
    </dialog>
  )
}
