'use client'

import Link from 'next/link'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { useReactToPrint } from 'react-to-print'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Calculator,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  Loader2,
  MessageSquare,
  RotateCcw,
  Save,
  Search,
  Table2,
  Trophy,
  Upload,
  UserCircle,
  X,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { DashboardPageHeader } from '@/components/dashboard/page-header'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { KEPRIBADIAN_FIELDS, KEPRIBADIAN_PREDIKAT, type KepribadianCode } from '@/lib/akademik/kepribadian'
import {
  hitungRingkasanSiswa,
  sanitizeDigitNilai,
  type ExcelImportDiffResult,
  type LegerKelasMeta,
  type LegerKitabCol,
  type LegerSiswaRow,
} from '@/lib/akademik/leger-utils'
import { downloadPdfFromHtml } from '@/lib/pdf/client'
import {
  getDataCatatanWali,
  getDataKepribadian,
  getDataNilaiPerKitab,
  getExcelTemplateData,
  getKelasListForLeger,
  getKitabPeganganForKelas,
  getLegerData,
  getTahunAjaranList,
  hitungDanSimpanLeger,
  previewImportNilaiExcel,
  simpanCatatanWali,
  simpanKepribadian,
  simpanNilaiCells,
  simpanNilaiExcelUpsert,
} from './actions'
import { exportLegerExcel, exportTemplateNilaiExcel } from './_leger-export'
import { LEGER_PDF_PAGE_STYLE, LegerPdfView } from './_leger-pdf-view'

type Mode = 'leger' | 'per-kitab' | 'kepribadian' | 'catatan' | 'excel'
type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

type PendingNilaiItem = {
  riwayat_id: string
  kitab_id: number
  nilai: number | null
  revision: number
}

type KepribadianFieldKey = (typeof KEPRIBADIAN_FIELDS)[number]['key']

type TahunAjaranOption = {
  id: number
  nama: string
  is_active: number
}

type KelasOption = {
  id: string
  nama_kelas: string
  marhalah_nama: string
  tahun_ajaran_nama: string
  wali_kelas_nama: string
}

type KitabPeganganOption = {
  id: string
  kitab_id: number
  kitab_nama: string
  sesi: string
  guru_id: number
  guru_nama: string
  label: string
}

type PerKitabRow = {
  riwayat_id: string
  nis: string
  nama: string
  nilai: number | string
}

type KepribadianRow = {
  riwayat_id: string
  nis: string
  nama: string
  kedisiplinan: KepribadianCode
  kebersihan: KepribadianCode
  kesopanan: KepribadianCode
  ibadah: KepribadianCode
  kemandirian: KepribadianCode
}

type CatatanRow = {
  riwayat_id: string
  nis: string
  nama: string
  catatan_wali_kelas: string
}

type PendingKepribadianItem = {
  riwayat_id: string
  kedisiplinan: KepribadianCode
  kebersihan: KepribadianCode
  kesopanan: KepribadianCode
  ibadah: KepribadianCode
  kemandirian: KepribadianCode
  revision: number
}

type PendingCatatanItem = {
  riwayat_id: string
  catatan: string
  revision: number
}

type LegerDataState = {
  kitab: LegerKitabCol[]
  kitabDiujikan: string[]
  siswa: LegerSiswaRow[]
  kelasMeta: LegerKelasMeta | null
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message
    if (typeof msg === 'string' && msg) return msg
  }
  return fallback
}

const MODE_OPTIONS: { id: Mode; label: string; icon: LucideIcon }[] = [
  { id: 'leger', label: 'Leger', icon: Table2 },
  { id: 'per-kitab', label: 'Per Kitab', icon: LayoutGrid },
  { id: 'kepribadian', label: 'Kepribadian', icon: UserCircle },
  { id: 'catatan', label: 'Catatan', icon: MessageSquare },
  { id: 'excel', label: 'Excel', icon: FileSpreadsheet },
]

const AUTOSAVE_DELAY_MS = 1000

export default function NilaiRaporPage() {
  const confirm = useConfirm()
  const [mode, setMode] = useState<Mode>('leger')
  const [tahunAjaranList, setTahunAjaranList] = useState<TahunAjaranOption[]>([])
  const [selectedTA, setSelectedTA] = useState<number | undefined>()
  const [kelasList, setKelasList] = useState<KelasOption[]>([])
  const [selectedKelas, setSelectedKelas] = useState('')
  const [selectedSemester, setSelectedSemester] = useState('1')

  const [dataLeger, setDataLeger] = useState<LegerDataState | null>(null)
  const [kitabPegangan, setKitabPegangan] = useState<KitabPeganganOption[]>([])
  const [selectedPegangan, setSelectedPegangan] = useState('')
  const [perKitabData, setPerKitabData] = useState<PerKitabRow[]>([])
  const [kepribadianData, setKepribadianData] = useState<KepribadianRow[]>([])
  const [catatanData, setCatatanData] = useState<CatatanRow[]>([])

  const [excelRawRows, setExcelRawRows] = useState<Record<string, unknown>[]>([])
  const [excelDiff, setExcelDiff] = useState<ExcelImportDiffResult | null>(null)
  const [excelFileName, setExcelFileName] = useState('')
  const [confirmUpdateOpen, setConfirmUpdateOpen] = useState(false)

  const [loading, setLoading] = useState(false)
  const [savingExcel, setSavingExcel] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [isCalculating, setIsCalculating] = useState(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle')
  const [saveErrorText, setSaveErrorText] = useState('')

  // ── Refs untuk debounced autosave & race-condition guard ──
  const pendingNilaiRef = useRef(new Map<string, Map<string, PendingNilaiItem>>())
  const pendingKepribadianRef = useRef(new Map<string, Map<string, PendingKepribadianItem>>())
  const pendingCatatanRef = useRef(new Map<string, Map<string, PendingCatatanItem>>())
  const autosaveTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const autosaveInFlightRef = useRef(new Set<string>())
  const flushPromisesRef = useRef(new Map<string, Promise<boolean>>())
  const changeRevisionRef = useRef(0)

  const kelasSeqRef = useRef(0)
  const peganganSeqRef = useRef(0)
  const dataSeqRef = useRef(0)

  const activeNilaiScopeRef = useRef('')
  const activeKepribadianScopeRef = useRef('')
  const activeCatatanScopeRef = useRef('')

  const pdfRef = useRef<HTMLDivElement | null>(null)

  const selectedPeganganData = useMemo(
    () => kitabPegangan.find(item => item.id === selectedPegangan),
    [kitabPegangan, selectedPegangan]
  )

  const selectedKelasObj = useMemo(
    () => kelasList.find(k => k.id === selectedKelas),
    [kelasList, selectedKelas]
  )

  const resolvedKelasMeta = useMemo<LegerKelasMeta>(() => {
    if (dataLeger?.kelasMeta) return dataLeger.kelasMeta
    const taName = tahunAjaranList.find(t => Number(t.id) === Number(selectedTA))?.nama || '-'
    return {
      id: selectedKelas,
      nama_kelas: selectedKelasObj?.nama_kelas || 'Kelas',
      marhalah_nama: selectedKelasObj?.marhalah_nama || '-',
      tahun_ajaran_nama: selectedKelasObj?.tahun_ajaran_nama || taName,
      wali_kelas_nama: selectedKelasObj?.wali_kelas_nama || '',
    }
  }, [dataLeger?.kelasMeta, selectedKelas, selectedKelasObj, tahunAjaranList, selectedTA])

  const nilaiScopeKey = selectedKelas ? `nilai:${selectedKelas}:${selectedSemester}` : ''
  const kepribadianScopeKey = selectedKelas ? `kepribadian:${selectedKelas}:${selectedSemester}` : ''
  const catatanScopeKey = selectedKelas ? `catatan:${selectedKelas}:${selectedSemester}` : ''

  activeNilaiScopeRef.current = nilaiScopeKey
  activeKepribadianScopeRef.current = kepribadianScopeKey
  activeCatatanScopeRef.current = catatanScopeKey

  const fallbackNativePrint = useReactToPrint({
    contentRef: pdfRef,
    documentTitle: `Leger_Nilai_Rapor_${resolvedKelasMeta.nama_kelas}_Smt_${selectedSemester}`,
    pageStyle: LEGER_PDF_PAGE_STYLE,
  })

  const hasAnyPending = useCallback(() => {
    for (const m of pendingNilaiRef.current.values()) if (m.size > 0) return true
    for (const m of pendingKepribadianRef.current.values()) if (m.size > 0) return true
    for (const m of pendingCatatanRef.current.values()) if (m.size > 0) return true
    return autosaveInFlightRef.current.size > 0
  }, [])

  const updateAggregateSaveStatus = useCallback(() => {
    const scope =
      mode === 'kepribadian'
        ? activeKepribadianScopeRef.current
        : mode === 'catatan'
          ? activeCatatanScopeRef.current
          : activeNilaiScopeRef.current

    if (!scope) {
      setSaveStatus('idle')
      return
    }
    const inFlight = autosaveInFlightRef.current.has(scope)
    const pendingCount =
      (pendingNilaiRef.current.get(scope)?.size ?? 0) +
      (pendingKepribadianRef.current.get(scope)?.size ?? 0) +
      (pendingCatatanRef.current.get(scope)?.size ?? 0)

    if (inFlight || pendingCount > 0) {
      setSaveStatus('saving')
    }
  }, [mode])

  const writeScopeDraft = (scopeKey: string) => {
    if (typeof window === 'undefined' || !scopeKey) return
    try {
      if (scopeKey.startsWith('nilai:')) {
        const map = pendingNilaiRef.current.get(scopeKey)
        if (!map?.size) sessionStorage.removeItem(`leger-draft:${scopeKey}`)
        else sessionStorage.setItem(`leger-draft:${scopeKey}`, JSON.stringify(Array.from(map.values())))
      } else if (scopeKey.startsWith('kepribadian:')) {
        const map = pendingKepribadianRef.current.get(scopeKey)
        if (!map?.size) sessionStorage.removeItem(`leger-draft:${scopeKey}`)
        else sessionStorage.setItem(`leger-draft:${scopeKey}`, JSON.stringify(Array.from(map.values())))
      } else if (scopeKey.startsWith('catatan:')) {
        const map = pendingCatatanRef.current.get(scopeKey)
        if (!map?.size) sessionStorage.removeItem(`leger-draft:${scopeKey}`)
        else sessionStorage.setItem(`leger-draft:${scopeKey}`, JSON.stringify(Array.from(map.values())))
      }
    } catch {}
  }

  const clearAutosaveTimer = (scopeKey: string) => {
    const timer = autosaveTimersRef.current.get(scopeKey)
    if (timer !== undefined) {
      clearTimeout(timer)
      autosaveTimersRef.current.delete(scopeKey)
    }
  }

  const hasPendingForScope = (scopeKey: string) => {
    if (scopeKey.startsWith('nilai:')) return (pendingNilaiRef.current.get(scopeKey)?.size ?? 0) > 0
    if (scopeKey.startsWith('kepribadian:')) return (pendingKepribadianRef.current.get(scopeKey)?.size ?? 0) > 0
    if (scopeKey.startsWith('catatan:')) return (pendingCatatanRef.current.get(scopeKey)?.size ?? 0) > 0
    return false
  }

  const flushScope = useCallback(async (scopeKey: string): Promise<boolean> => {
    if (!scopeKey) return true
    clearAutosaveTimer(scopeKey)

    const existingPromise = flushPromisesRef.current.get(scopeKey)
    if (existingPromise) return existingPromise

    if (!hasPendingForScope(scopeKey)) return true

    const promise = (async (): Promise<boolean> => {
      autosaveInFlightRef.current.add(scopeKey)
      setSaveStatus('saving')
      setSaveErrorText('')

      try {
        while (hasPendingForScope(scopeKey)) {
          const [, , smtStr] = scopeKey.split(':')
          const semesterNum = Number(smtStr)

          if (scopeKey.startsWith('nilai:')) {
            const pendingMap = pendingNilaiRef.current.get(scopeKey)
            if (!pendingMap?.size) break
            const snapshot = new Map(pendingMap)
            const payload = Array.from(snapshot.values()).map(item => ({
              riwayat_id: item.riwayat_id,
              kitab_id: item.kitab_id,
              nilai: item.nilai,
            }))
            const res = await simpanNilaiCells(semesterNum, payload)
            if (res?.error) throw new Error(res.error)

            const latest = pendingNilaiRef.current.get(scopeKey)
            if (latest) {
              for (const [cellKey, snapItem] of snapshot) {
                if (latest.get(cellKey)?.revision === snapItem.revision) {
                  latest.delete(cellKey)
                }
              }
              if (!latest.size) pendingNilaiRef.current.delete(scopeKey)
            }
          } else if (scopeKey.startsWith('kepribadian:')) {
            const pendingMap = pendingKepribadianRef.current.get(scopeKey)
            if (!pendingMap?.size) break
            const snapshot = new Map(pendingMap)
            const payload = Array.from(snapshot.values()).map(item => ({
              riwayat_id: item.riwayat_id,
              kedisiplinan: item.kedisiplinan,
              kebersihan: item.kebersihan,
              kesopanan: item.kesopanan,
              ibadah: item.ibadah,
              kemandirian: item.kemandirian,
            }))
            const res = await simpanKepribadian(semesterNum, payload)
            if (res?.error) throw new Error(res.error)

            const latest = pendingKepribadianRef.current.get(scopeKey)
            if (latest) {
              for (const [rid, snapItem] of snapshot) {
                if (latest.get(rid)?.revision === snapItem.revision) {
                  latest.delete(rid)
                }
              }
              if (!latest.size) pendingKepribadianRef.current.delete(scopeKey)
            }
          } else if (scopeKey.startsWith('catatan:')) {
            const pendingMap = pendingCatatanRef.current.get(scopeKey)
            if (!pendingMap?.size) break
            const snapshot = new Map(pendingMap)
            const payload = Array.from(snapshot.values()).map(item => ({
              riwayat_id: item.riwayat_id,
              catatan: item.catatan,
            }))
            const res = await simpanCatatanWali(semesterNum, payload)
            if (res?.error) throw new Error(res.error)

            const latest = pendingCatatanRef.current.get(scopeKey)
            if (latest) {
              for (const [rid, snapItem] of snapshot) {
                if (latest.get(rid)?.revision === snapItem.revision) {
                  latest.delete(rid)
                }
              }
              if (!latest.size) pendingCatatanRef.current.delete(scopeKey)
            }
          }
          writeScopeDraft(scopeKey)
        }

        if (
          scopeKey === activeNilaiScopeRef.current ||
          scopeKey === activeKepribadianScopeRef.current ||
          scopeKey === activeCatatanScopeRef.current
        ) {
          setSaveStatus('saved')
          setSaveErrorText('')
        }
        return true
      } catch (err: unknown) {
        const message = getErrorMessage(err, 'Gagal menyimpan perubahan.')
        console.error('[nilai-rapor] autosave gagal:', err)
        setSaveStatus('error')
        setSaveErrorText(message)
        return false
      } finally {
        autosaveInFlightRef.current.delete(scopeKey)
        flushPromisesRef.current.delete(scopeKey)
      }
    })()

    flushPromisesRef.current.set(scopeKey, promise)
    return promise
  }, [])

  const scheduleAutosave = useCallback(
    (scopeKey: string, delay = AUTOSAVE_DELAY_MS) => {
      if (!scopeKey) return
      clearAutosaveTimer(scopeKey)
      setSaveStatus('saving')
      setSaveErrorText('')
      const timer = setTimeout(() => {
        autosaveTimersRef.current.delete(scopeKey)
        void flushScope(scopeKey)
      }, delay)
      autosaveTimersRef.current.set(scopeKey, timer)
    },
    [flushScope]
  )

  const flushAllPending = useCallback(async (): Promise<boolean> => {
    const scopeKeys = new Set<string>([
      ...pendingNilaiRef.current.keys(),
      ...pendingKepribadianRef.current.keys(),
      ...pendingCatatanRef.current.keys(),
      ...autosaveInFlightRef.current.values(),
    ])
    if (!scopeKeys.size) return true
    const results = await Promise.all(Array.from(scopeKeys).map(k => flushScope(k)))
    return results.every(Boolean)
  }, [flushScope])

  const retryAutosave = () => {
    const scope =
      mode === 'kepribadian'
        ? kepribadianScopeKey
        : mode === 'catatan'
          ? catatanScopeKey
          : nilaiScopeKey
    if (scope && hasPendingForScope(scope)) {
      void flushScope(scope)
    } else {
      void flushAllPending()
    }
  }

  // Cleanup timers on unmount
  useEffect(() => {
    const timers = autosaveTimersRef.current
    return () => {
      for (const timer of timers.values()) clearTimeout(timer)
    }
  }, [])

  // Warn before unloading if pending changes haven't flushed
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

  // Responsive default mode
  useEffect(() => {
    const isMobile = window.matchMedia('(max-width: 767px)').matches
    if (isMobile) setMode('per-kitab')
  }, [])

  // Load Tahun Ajaran
  useEffect(() => {
    getTahunAjaranList().then(list => {
      setTahunAjaranList(list)
      const aktif = list.find(t => t.is_active === 1)
      if (aktif) setSelectedTA(aktif.id)
      else if (list.length > 0) setSelectedTA(list[0].id)
    })
  }, [])

  // Load Kelas on TA change
  useEffect(() => {
    if (!selectedTA) return
    const seq = ++kelasSeqRef.current
    setSelectedKelas('')
    setDataLeger(null)
    setKitabPegangan([])
    setPerKitabData([])
    setKepribadianData([])
    setCatatanData([])
    getKelasListForLeger(selectedTA).then(data => {
      if (seq !== kelasSeqRef.current) return
      setKelasList(data)
      if (data.length > 0) setSelectedKelas(data[0].id)
    })
  }, [selectedTA])

  // Load Kitab Pegangan on Kelas / TA change
  useEffect(() => {
    if (!selectedKelas) return
    const seq = ++peganganSeqRef.current
    setSelectedPegangan('')
    setPerKitabData([])
    getKitabPeganganForKelas(selectedKelas, selectedTA).then(rows => {
      if (seq !== peganganSeqRef.current) return
      setKitabPegangan(rows)
      if (rows.length > 0) setSelectedPegangan(rows[0].id)
    })
  }, [selectedKelas, selectedTA])

  // Clear Excel preview when context changes
  useEffect(() => {
    setExcelRawRows([])
    setExcelDiff(null)
    setExcelFileName('')
    setConfirmUpdateOpen(false)
  }, [selectedTA, selectedKelas, selectedSemester])

  const applyPendingToLeger = (serverData: LegerDataState, scopeKey: string): LegerDataState => {
    const pendingMap = pendingNilaiRef.current.get(scopeKey)
    if (!pendingMap?.size || !serverData.siswa.length) return serverData

    const updatedSiswa = serverData.siswa.map(s => {
      let changed = false
      const nextNilai = { ...s.nilai }
      for (const item of pendingMap.values()) {
        if (item.riwayat_id !== s.riwayat_id) continue
        const key = String(item.kitab_id)
        if (key in nextNilai) {
          nextNilai[key] = item.nilai
          changed = true
        }
      }
      if (!changed) return s
      const summary = hitungRingkasanSiswa(nextNilai, serverData.kitab)
      return {
        ...s,
        nilai: nextNilai,
        jumlah: summary.jumlah,
        rata: summary.rata,
        predikat: typeof s.rank === 'number' ? summary.predikat : s.predikat,
      }
    })
    return { ...serverData, siswa: updatedSiswa }
  }

  const restoreDraftIfAny = (scopeKey: string) => {
    if (typeof window === 'undefined' || !scopeKey) return false
    try {
      const raw = sessionStorage.getItem(`leger-draft:${scopeKey}`)
      if (!raw) return false
      const parsed = JSON.parse(raw)
      if (!Array.isArray(parsed) || parsed.length === 0) return false

      if (scopeKey.startsWith('nilai:')) {
        let map = pendingNilaiRef.current.get(scopeKey)
        if (!map) {
          map = new Map()
          pendingNilaiRef.current.set(scopeKey, map)
        }
        for (const item of parsed) {
          if (!item?.riwayat_id || !Number.isInteger(Number(item.kitab_id))) continue
          const cellKey = `${item.riwayat_id}:${item.kitab_id}`
          if (!map.has(cellKey)) {
            map.set(cellKey, {
              riwayat_id: String(item.riwayat_id),
              kitab_id: Number(item.kitab_id),
              nilai: item.nilai ?? null,
              revision: ++changeRevisionRef.current,
            })
          }
        }
        if (map.size > 0) {
          scheduleAutosave(scopeKey, 500)
          return true
        }
      } else if (scopeKey.startsWith('kepribadian:')) {
        let map = pendingKepribadianRef.current.get(scopeKey)
        if (!map) {
          map = new Map()
          pendingKepribadianRef.current.set(scopeKey, map)
        }
        for (const item of parsed) {
          if (!item?.riwayat_id) continue
          if (!map.has(item.riwayat_id)) {
            map.set(item.riwayat_id, { ...item, revision: ++changeRevisionRef.current })
          }
        }
        if (map.size > 0) {
          scheduleAutosave(scopeKey, 500)
          return true
        }
      } else if (scopeKey.startsWith('catatan:')) {
        let map = pendingCatatanRef.current.get(scopeKey)
        if (!map) {
          map = new Map()
          pendingCatatanRef.current.set(scopeKey, map)
        }
        for (const item of parsed) {
          if (!item?.riwayat_id) continue
          if (!map.has(item.riwayat_id)) {
            map.set(item.riwayat_id, {
              riwayat_id: String(item.riwayat_id),
              catatan: String(item.catatan ?? ''),
              revision: ++changeRevisionRef.current,
            })
          }
        }
        if (map.size > 0) {
          scheduleAutosave(scopeKey, 500)
          return true
        }
      }
    } catch {}
    return false
  }

  const loadLeger = useCallback(async () => {
    if (!selectedKelas) return
    const seq = ++dataSeqRef.current
    const scopeKey = `nilai:${selectedKelas}:${selectedSemester}`
    setLoading(true)
    try {
      await flushScope(scopeKey)
      const serverData = await getLegerData(selectedKelas, Number(selectedSemester))
      if (seq !== dataSeqRef.current) return
      const restored = restoreDraftIfAny(scopeKey)
      setDataLeger(applyPendingToLeger(serverData, scopeKey))
      if (restored) toast.info('Draft nilai yang belum tersimpan dipulihkan.')
      if (!hasPendingForScope(scopeKey) && !autosaveInFlightRef.current.has(scopeKey)) {
        setSaveStatus('idle')
      }
    } finally {
      if (seq === dataSeqRef.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKelas, selectedSemester, flushScope])

  const loadPerKitab = useCallback(async () => {
    if (!selectedKelas || !selectedPeganganData) return
    const seq = ++dataSeqRef.current
    const scopeKey = `nilai:${selectedKelas}:${selectedSemester}`
    const kitabId = Number(selectedPeganganData.kitab_id)
    setLoading(true)
    try {
      await flushScope(scopeKey)
      const rows = await getDataNilaiPerKitab(selectedKelas, kitabId, Number(selectedSemester))
      if (seq !== dataSeqRef.current) return
      const restored = restoreDraftIfAny(scopeKey)
      const pendingMap = pendingNilaiRef.current.get(scopeKey)
      const merged = pendingMap?.size
        ? rows.map(r => {
            const p = pendingMap.get(`${r.riwayat_id}:${kitabId}`)
            return p ? { ...r, nilai: p.nilai ?? '' } : r
          })
        : rows
      setPerKitabData(merged)
      if (restored) toast.info('Draft nilai yang belum tersimpan dipulihkan.')
      if (!hasPendingForScope(scopeKey) && !autosaveInFlightRef.current.has(scopeKey)) {
        setSaveStatus('idle')
      }
    } finally {
      if (seq === dataSeqRef.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKelas, selectedSemester, selectedPeganganData, flushScope])

  const loadKepribadian = useCallback(async () => {
    if (!selectedKelas) return
    const seq = ++dataSeqRef.current
    const scopeKey = `kepribadian:${selectedKelas}:${selectedSemester}`
    setLoading(true)
    try {
      await flushScope(scopeKey)
      const rows = await getDataKepribadian(selectedKelas, Number(selectedSemester))
      if (seq !== dataSeqRef.current) return
      const restored = restoreDraftIfAny(scopeKey)
      const pendingMap = pendingKepribadianRef.current.get(scopeKey)
      const merged = pendingMap?.size
        ? rows.map(r => {
            const p = pendingMap.get(r.riwayat_id)
            return p
              ? {
                  ...r,
                  kedisiplinan: p.kedisiplinan,
                  kebersihan: p.kebersihan,
                  kesopanan: p.kesopanan,
                  ibadah: p.ibadah,
                  kemandirian: p.kemandirian,
                }
              : r
          })
        : rows
      setKepribadianData(merged)
      if (restored) toast.info('Draft kepribadian yang belum tersimpan dipulihkan.')
      if (!hasPendingForScope(scopeKey) && !autosaveInFlightRef.current.has(scopeKey)) {
        setSaveStatus('idle')
      }
    } finally {
      if (seq === dataSeqRef.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKelas, selectedSemester, flushScope])

  const loadCatatan = useCallback(async () => {
    if (!selectedKelas) return
    const seq = ++dataSeqRef.current
    const scopeKey = `catatan:${selectedKelas}:${selectedSemester}`
    setLoading(true)
    try {
      await flushScope(scopeKey)
      const rows = await getDataCatatanWali(selectedKelas, Number(selectedSemester))
      if (seq !== dataSeqRef.current) return
      const restored = restoreDraftIfAny(scopeKey)
      const pendingMap = pendingCatatanRef.current.get(scopeKey)
      const merged = pendingMap?.size
        ? rows.map(r => {
            const p = pendingMap.get(r.riwayat_id)
            return p ? { ...r, catatan_wali_kelas: p.catatan } : r
          })
        : rows
      setCatatanData(merged)
      if (restored) toast.info('Draft catatan wali yang belum tersimpan dipulihkan.')
      if (!hasPendingForScope(scopeKey) && !autosaveInFlightRef.current.has(scopeKey)) {
        setSaveStatus('idle')
      }
    } finally {
      if (seq === dataSeqRef.current) setLoading(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKelas, selectedSemester, flushScope])

  // Load mode data when context changes
  useEffect(() => {
    if (!selectedKelas) return
    if (mode === 'leger' || mode === 'excel') void loadLeger()
    if (mode === 'kepribadian') void loadKepribadian()
    if (mode === 'catatan') void loadCatatan()
  }, [selectedKelas, selectedSemester, mode, loadLeger, loadKepribadian, loadCatatan])

  useEffect(() => {
    if (mode !== 'per-kitab' || !selectedKelas || !selectedPeganganData) return
    void loadPerKitab()
  }, [mode, selectedKelas, selectedSemester, selectedPeganganData, loadPerKitab])

  useEffect(() => {
    updateAggregateSaveStatus()
  }, [mode, selectedKelas, selectedSemester, updateAggregateSaveStatus])

  // Flush pending changes in background before switching mode/context
  const switchMode = (nextMode: Mode) => {
    if (nextMode === mode) return
    void flushAllPending()
    setMode(nextMode)
  }

  const handleChangeTA = (nextTA: number) => {
    void flushAllPending()
    setSelectedTA(nextTA)
  }

  const handleChangeKelas = (nextKelas: string) => {
    void flushAllPending()
    setSelectedKelas(nextKelas)
  }

  const handleChangeSemester = (nextSemester: string) => {
    void flushAllPending()
    setSelectedSemester(nextSemester)
  }

  // ── Queue helpers for Autosave ──
  const queueNilaiCells = (
    cells: { riwayat_id: string; kitab_id: number; nilai: number | null }[],
    scopeKey = nilaiScopeKey
  ) => {
    if (!scopeKey || !cells.length) return
    let map = pendingNilaiRef.current.get(scopeKey)
    if (!map) {
      map = new Map()
      pendingNilaiRef.current.set(scopeKey, map)
    }
    for (const c of cells) {
      map.set(`${c.riwayat_id}:${c.kitab_id}`, {
        riwayat_id: c.riwayat_id,
        kitab_id: c.kitab_id,
        nilai: c.nilai,
        revision: ++changeRevisionRef.current,
      })
    }
    writeScopeDraft(scopeKey)
    scheduleAutosave(scopeKey)
  }

  const updateLegerCell = (riwayatId: string, kitabCol: LegerKitabCol, rawValue: string) => {
    const clean = sanitizeDigitNilai(rawValue)
    const numericVal = clean === '' ? null : Number(clean)

    setDataLeger(prev => {
      if (!prev) return prev
      return {
        ...prev,
        siswa: prev.siswa.map(s => {
          if (s.riwayat_id !== riwayatId) return s
          const nextNilai = { ...s.nilai, [kitabCol.id]: numericVal }
          const summary = hitungRingkasanSiswa(nextNilai, prev.kitab)
          return {
            ...s,
            nilai: nextNilai,
            jumlah: summary.jumlah,
            rata: summary.rata,
            predikat: typeof s.rank === 'number' || summary.jumlah > 0 ? summary.predikat : '-',
          }
        }),
      }
    })

    queueNilaiCells([{ riwayat_id: riwayatId, kitab_id: kitabCol.kitab_id, nilai: numericVal }])
  }

  const applyBulkLegerKitab = async (kitabCol: LegerKitabCol, rawValue: string): Promise<boolean> => {
    const clean = sanitizeDigitNilai(rawValue)
    if (clean === '' || !dataLeger?.siswa?.length) return false
    const numericVal = Number(clean)

    const hasExisting = dataLeger.siswa.some(
      s => typeof s.nilai?.[kitabCol.id] === 'number' && Number.isFinite(s.nilai[kitabCol.id])
    )
    if (hasExisting) {
      const ok = await confirm(
        `Terapkan nilai ${numericVal} ke seluruh ${dataLeger.siswa.length} santri pada kitab "${kitabCol.nama}"?`,
        {
          title: 'Terapkan Nilai Massal',
          confirmLabel: 'Ya, Terapkan',
          variant: 'warning',
        }
      )
      if (!ok) return false
    }

    const cells = dataLeger.siswa.map(s => ({
      riwayat_id: s.riwayat_id,
      kitab_id: kitabCol.kitab_id,
      nilai: numericVal,
    }))

    setDataLeger(prev => {
      if (!prev) return prev
      return {
        ...prev,
        siswa: prev.siswa.map(s => {
          const nextNilai = { ...s.nilai, [kitabCol.id]: numericVal }
          const summary = hitungRingkasanSiswa(nextNilai, prev.kitab)
          return {
            ...s,
            nilai: nextNilai,
            jumlah: summary.jumlah,
            rata: summary.rata,
            predikat: summary.predikat,
          }
        }),
      }
    })

    queueNilaiCells(cells)
    toast.success(`Nilai ${numericVal} diterapkan ke kolom ${kitabCol.nama} (menyimpan otomatis).`)
    return true
  }

  const updatePerKitabCell = (riwayatId: string, rawValue: string) => {
    if (!selectedPeganganData) return
    const clean = sanitizeDigitNilai(rawValue)
    const numericVal = clean === '' ? null : Number(clean)
    const kitabId = Number(selectedPeganganData.kitab_id)

    setPerKitabData(prev =>
      prev.map(row => (row.riwayat_id === riwayatId ? { ...row, nilai: clean } : row))
    )
    queueNilaiCells([{ riwayat_id: riwayatId, kitab_id: kitabId, nilai: numericVal }])
  }

  const applyBulkPerKitab = async (rawValue: string): Promise<boolean> => {
    if (!selectedPeganganData || !perKitabData.length) return false
    const clean = sanitizeDigitNilai(rawValue)
    if (clean === '') return false
    const numericVal = Number(clean)
    const kitabId = Number(selectedPeganganData.kitab_id)

    const hasExisting = perKitabData.some(row => row.nilai !== '' && row.nilai !== null && row.nilai !== undefined)
    if (hasExisting) {
      const ok = await confirm(
        `Terapkan nilai ${numericVal} ke seluruh ${perKitabData.length} santri pada kitab "${selectedPeganganData.kitab_nama}"?`,
        {
          title: 'Terapkan Nilai Massal',
          confirmLabel: 'Ya, Terapkan',
          variant: 'warning',
        }
      )
      if (!ok) return false
    }

    setPerKitabData(prev => prev.map(row => ({ ...row, nilai: clean })))
    queueNilaiCells(
      perKitabData.map(row => ({
        riwayat_id: row.riwayat_id,
        kitab_id: kitabId,
        nilai: numericVal,
      }))
    )
    toast.success(`Nilai ${numericVal} diterapkan ke semua santri (menyimpan otomatis).`)
    return true
  }

  const queueKepribadianRows = (rows: KepribadianRow[], scopeKey = kepribadianScopeKey) => {
    if (!scopeKey || !rows.length) return
    let map = pendingKepribadianRef.current.get(scopeKey)
    if (!map) {
      map = new Map()
      pendingKepribadianRef.current.set(scopeKey, map)
    }
    for (const row of rows) {
      map.set(row.riwayat_id, {
        riwayat_id: row.riwayat_id,
        kedisiplinan: row.kedisiplinan || 'B',
        kebersihan: row.kebersihan || 'B',
        kesopanan: row.kesopanan || 'B',
        ibadah: row.ibadah || 'B',
        kemandirian: row.kemandirian || 'B',
        revision: ++changeRevisionRef.current,
      })
    }
    writeScopeDraft(scopeKey)
    scheduleAutosave(scopeKey)
  }

  const updateKepribadianCell = (
    riwayatId: string,
    field: KepribadianFieldKey,
    value: KepribadianCode
  ) => {
    const nextRows = kepribadianData.map(row =>
      row.riwayat_id === riwayatId ? { ...row, [field]: value } : row
    )
    setKepribadianData(nextRows)
    const changedRow = nextRows.find(r => r.riwayat_id === riwayatId)
    if (changedRow) queueKepribadianRows([changedRow])
  }

  const applyBulkKepribadian = (field: KepribadianFieldKey, value: KepribadianCode) => {
    if (!value) return
    const nextRows = kepribadianData.map(row => ({ ...row, [field]: value }))
    setKepribadianData(nextRows)
    queueKepribadianRows(nextRows)
  }

  const updateCatatanCell = (riwayatId: string, value: string) => {
    setCatatanData(prev =>
      prev.map(row => (row.riwayat_id === riwayatId ? { ...row, catatan_wali_kelas: value } : row))
    )
    if (!catatanScopeKey) return
    let map = pendingCatatanRef.current.get(catatanScopeKey)
    if (!map) {
      map = new Map()
      pendingCatatanRef.current.set(catatanScopeKey, map)
    }
    map.set(riwayatId, {
      riwayat_id: riwayatId,
      catatan: value,
      revision: ++changeRevisionRef.current,
    })
    writeScopeDraft(catatanScopeKey)
    scheduleAutosave(catatanScopeKey)
  }

  // ── Actions: Hitung, Export Excel, Export PDF ──
  const handleHitung = async () => {
    if (!dataLeger?.siswa?.length || !dataLeger?.kitab?.length) return
    if (!await confirm('Hitung ulang Jumlah, Rata-rata, dan Ranking seluruh siswa di kelas ini?')) return

    setIsCalculating(true)
    const toastId = toast.loading('Menyimpan perubahan terakhir & mengkalkulasi ranking...')
    try {
      const flushed = await flushAllPending()
      if (!flushed) {
        toast.error('Gagal menyimpan perubahan terbaru. Klik "Coba lagi" terlebih dahulu.', { id: toastId })
        return
      }
      const res = await hitungDanSimpanLeger(selectedKelas, Number(selectedSemester))
      if (res?.error) {
        toast.error(res.error, { id: toastId })
        return
      }
      await loadLeger()
      toast.success('Selesai! Jumlah, rata-rata, dan ranking berhasil diperbarui.', { id: toastId })
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal menghitung ranking.'), { id: toastId })
    } finally {
      setIsCalculating(false)
    }
  }

  const handleExportExcel = async () => {
    if (!dataLeger?.siswa?.length || !dataLeger?.kitab?.length) return
    setIsExporting(true)
    const toastId = toast.loading('Menyiapkan file Excel Leger...')
    try {
      const flushed = await flushAllPending()
      if (!flushed) {
        toast.error('Gagal menyimpan perubahan terakhir sebelum export.', { id: toastId })
        return
      }
      const fresh = await getLegerData(selectedKelas, Number(selectedSemester))
      setDataLeger(fresh)
      await exportLegerExcel({
        kelasMeta: fresh.kelasMeta ?? resolvedKelasMeta,
        semester: Number(selectedSemester),
        kitab: fresh.kitab,
        siswa: fresh.siswa,
      })
      toast.success('File Excel Leger berhasil diunduh.', { id: toastId })
    } catch (err: unknown) {
      console.error('[leger] export excel gagal:', err)
      toast.error(getErrorMessage(err, 'Gagal membuat file Excel.'), { id: toastId })
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportPdf = async () => {
    if (!dataLeger?.siswa?.length || !dataLeger?.kitab?.length) return
    setIsExporting(true)
    const toastId = toast.loading('Menyiapkan dokumen PDF Leger...')
    try {
      const flushed = await flushAllPending()
      if (!flushed) {
        toast.error('Gagal menyimpan perubahan terakhir sebelum export PDF.', { id: toastId })
        return
      }
      const fresh = await getLegerData(selectedKelas, Number(selectedSemester))
      setDataLeger(fresh)

      // Tunggu 1 frame agar DOM off-screen LegerPdfView selesai render data terbaru
      await new Promise(resolve => requestAnimationFrame(() => resolve(undefined)))

      const smt = Number(selectedSemester) === 1 ? 'Ganjil' : 'Genap'
      const ta = (fresh.kelasMeta?.tahun_ajaran_nama || resolvedKelasMeta.tahun_ajaran_nama).replace(/\//g, '-')
      const docTitle = `Leger_Nilai_Rapor_${fresh.kelasMeta?.nama_kelas || resolvedKelasMeta.nama_kelas}_Smt_${smt}_${ta}`

      try {
        await downloadPdfFromHtml({
          contentRef: pdfRef,
          documentTitle: docTitle,
          filename: docTitle,
          pageStyle: LEGER_PDF_PAGE_STYLE,
          pdfOptions: {
            printBackground: true,
            preferCSSPageSize: true,
          },
        })
        toast.success('File PDF Leger berhasil diunduh.', { id: toastId })
      } catch (pdfErr: unknown) {
        const msg = getErrorMessage(pdfErr, '')
        if (/Konfigurasi Cloudflare Browser Run/i.test(msg) || /fetch/i.test(msg)) {
          toast.info('Membuka dialog cetak PDF dari browser.', { id: toastId })
          fallbackNativePrint()
        } else {
          throw pdfErr
        }
      }
    } catch (err: unknown) {
      console.error('[leger] export pdf gagal:', err)
      toast.error(getErrorMessage(err, 'Gagal membuat file PDF.'), { id: toastId })
    } finally {
      setIsExporting(false)
    }
  }

  // ── Excel Template & Upsert Handlers ──
  const handleDownloadTemplate = async () => {
    if (!selectedKelas) {
      toast.warning('Pilih kelas terlebih dahulu.')
      return
    }
    const toastId = toast.loading('Menyiapkan template Excel terisi...')
    try {
      const flushed = await flushAllPending()
      if (!flushed) {
        toast.error('Selesaikan penyimpanan perubahan sebelum mengunduh template.', { id: toastId })
        return
      }
      const res = await getExcelTemplateData(selectedKelas, Number(selectedSemester))
      if ('error' in res && res.error) {
        toast.error(res.error, { id: toastId })
        return
      }
      if (!res.kitab?.length) {
        toast.warning('Belum ada kitab di Pembagian Kitab Guru untuk kelas ini.', { id: toastId })
        return
      }
      if (!res.rows?.length) {
        toast.warning('Belum ada santri aktif di kelas ini.', { id: toastId })
        return
      }
      await exportTemplateNilaiExcel({
        kelasMeta: res.kelasMeta ?? resolvedKelasMeta,
        semester: Number(selectedSemester),
        kitab: res.kitab,
        rows: res.rows,
      })
      toast.success('Template Excel siap diisi & berhasil diunduh.', { id: toastId })
    } catch (err: unknown) {
      console.error('[leger] download template gagal:', err)
      toast.error(getErrorMessage(err, 'Gagal menyiapkan template Excel.'), { id: toastId })
    }
  }

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!selectedKelas) {
      toast.warning('Pilih kelas terlebih dahulu.')
      return
    }

    const toastId = toast.loading('Membaca & membandingkan data Excel dengan database...')
    try {
      const flushed = await flushAllPending()
      if (!flushed) {
        toast.error('Gagal menyimpan edit lokal sebelum membaca file Excel.', { id: toastId })
        return
      }
      const XLSX = await import('xlsx')
      const buffer = await file.arrayBuffer()
      const wb = XLSX.read(buffer, { type: 'array' })
      const targetSheetName = wb.SheetNames.includes('Template Nilai')
        ? 'Template Nilai'
        : wb.SheetNames[0]
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[targetSheetName], {
        defval: '',
      })

      const res = await previewImportNilaiExcel(selectedKelas, Number(selectedSemester), rawRows)
      if ('error' in res || !('diff' in res) || !res.diff) {
        toast.error(('error' in res && res.error) || 'Gagal membaca data preview Excel.', { id: toastId })
        return
      }

      const diff = res.diff
      setExcelRawRows(rawRows)
      setExcelDiff(diff)
      setExcelFileName(file.name)

      if (diff.errors.length > 0) {
        toast.warning(`File dimuat dengan ${diff.errors.length} masalah validasi.`, { id: toastId })
      } else if (diff.updates.length > 0) {
        toast.info(
          `Terdeteksi ${diff.inserts.length} nilai baru & ${diff.updates.length} nilai berubah (perlu konfirmasi).`,
          { id: toastId }
        )
      } else if (diff.inserts.length > 0) {
        toast.success(`Siap menyimpan ${diff.inserts.length} nilai baru.`, { id: toastId })
      } else {
        toast.info('Tidak ada perbedaan nilai dengan data yang sudah tersimpan.', { id: toastId })
      }
    } catch (err: unknown) {
      console.error('[leger] parse excel gagal:', err)
      toast.error('Format file Excel tidak valid atau rusak.', { id: toastId })
    }
  }

  const executeExcelUpsert = async (allowUpdate: boolean) => {
    if (!excelRawRows.length) return
    setSavingExcel(true)
    setConfirmUpdateOpen(false)
    const toastId = toast.loading('Menyimpan hasil import Excel...')
    try {
      const res = await simpanNilaiExcelUpsert(
        selectedKelas,
        Number(selectedSemester),
        excelRawRows,
        { allowUpdate }
      )
      if ('error' in res && res.error) {
        toast.error(res.error, { id: toastId })
        return
      }
      if ('needsConfirmation' in res && res.needsConfirmation) {
        setExcelDiff(res.diff)
        setConfirmUpdateOpen(true)
        toast.info('Ada nilai yang berubah. Konfirmasi terlebih dahulu sebelum memperbarui.', {
          id: toastId,
        })
        return
      }
      if ('success' in res && res.success) {
        setExcelRawRows([])
        setExcelDiff(null)
        setExcelFileName('')
        await loadLeger()
        toast.success(
          `Import selesai: ${res.inserted} nilai baru, ${res.updated} diperbarui, ${res.unchanged} sama.`,
          { id: toastId }
        )
      }
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Gagal menyimpan import Excel.'), { id: toastId })
    } finally {
      setSavingExcel(false)
    }
  }

  const handleRequestSimpanExcel = () => {
    if (!excelDiff) return
    if (excelDiff.errors.length > 0) {
      toast.error('Perbaiki seluruh error validasi pada file Excel terlebih dahulu.')
      return
    }
    if (excelDiff.inserts.length === 0 && excelDiff.updates.length === 0) {
      toast.info('Tidak ada perubahan nilai untuk disimpan.')
      return
    }
    if (excelDiff.updates.length > 0) {
      setConfirmUpdateOpen(true)
      return
    }
    void executeExcelUpsert(false)
  }

  const showFloatingSavePill =
    Boolean(selectedKelas) &&
    mode !== 'excel' &&
    saveStatus !== 'idle'

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-24">
      <DashboardPageHeader
        title="Nilai Rapor"
        description="Input nilai otomatis tersimpan, leger, kepribadian, catatan wali, serta import & export rapi."
      />

      {/* Filter Bar */}
      <div className="rounded-2xl border bg-white p-4 shadow-sm">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1.2fr)_180px_56px] xl:items-end">
          <div>
            <label className="mb-1 flex items-center gap-1 text-xs font-bold uppercase text-slate-500">
              <CalendarDays className="h-3 w-3" /> Tahun Ajaran
            </label>
            <select
              className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 outline-none"
              value={selectedTA ?? ''}
              onChange={e => handleChangeTA(Number(e.target.value))}
            >
              {tahunAjaranList.map(ta => (
                <option key={ta.id} value={ta.id}>
                  {ta.nama}
                  {ta.is_active ? ' (Aktif)' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-500">Kelas</label>
            <select
              className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 outline-none"
              value={selectedKelas}
              onChange={e => handleChangeKelas(e.target.value)}
            >
              {kelasList.map(k => (
                <option key={k.id} value={k.id}>
                  {k.nama_kelas}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-500">Semester</label>
            <select
              className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 outline-none"
              value={selectedSemester}
              onChange={e => handleChangeSemester(e.target.value)}
            >
              <option value="1">Ganjil</option>
              <option value="2">Genap</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => {
              void flushAllPending().then(() => {
                if (mode === 'per-kitab') void loadPerKitab()
                else if (mode === 'kepribadian') void loadKepribadian()
                else if (mode === 'catatan') void loadCatatan()
                else void loadLeger()
              })
            }}
            disabled={loading || !selectedKelas}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 font-bold text-white disabled:opacity-50 sm:col-span-2 xl:col-span-1"
            title="Muat ulang data"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-5 w-5" />}
            <span className="xl:hidden">Tampilkan</span>
          </button>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="flex gap-2 overflow-x-auto rounded-2xl border bg-white p-2 shadow-sm">
        {MODE_OPTIONS.map(item => {
          const Icon = item.icon
          const active = mode === item.id
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchMode(item.id)}
              className={`flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-bold transition-colors ${
                active ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          )
        })}
      </div>

      {/* Active Mode Content */}
      {loading ? (
        <div className="rounded-xl border bg-white py-20 text-center shadow-sm">
          <Loader2 className="mx-auto h-10 w-10 animate-spin text-blue-500" />
        </div>
      ) : mode === 'leger' ? (
        <LegerMatrix
          dataLeger={dataLeger}
          updateLegerCell={updateLegerCell}
          applyBulkLegerKitab={applyBulkLegerKitab}
          onHitung={handleHitung}
          onExportExcel={handleExportExcel}
          onExportPdf={handleExportPdf}
          isCalculating={isCalculating}
          isExporting={isExporting}
          saveStatus={saveStatus}
          saveErrorText={saveErrorText}
          onRetrySave={retryAutosave}
        />
      ) : mode === 'per-kitab' ? (
        <PerKitabPanel
          kitabPegangan={kitabPegangan}
          selectedPegangan={selectedPegangan}
          setSelectedPegangan={(val: string) => {
            void flushAllPending()
            setSelectedPegangan(val)
          }}
          data={perKitabData}
          onUpdateCell={updatePerKitabCell}
          onApplyBulk={applyBulkPerKitab}
          saveStatus={saveStatus}
          saveErrorText={saveErrorText}
          onRetrySave={retryAutosave}
        />
      ) : mode === 'kepribadian' ? (
        <KepribadianPanel
          data={kepribadianData}
          onUpdateCell={updateKepribadianCell}
          applyBulkKepribadian={applyBulkKepribadian}
          saveStatus={saveStatus}
          saveErrorText={saveErrorText}
          onRetrySave={retryAutosave}
        />
      ) : mode === 'catatan' ? (
        <CatatanPanel
          data={catatanData}
          onUpdateCell={updateCatatanCell}
          saveStatus={saveStatus}
          saveErrorText={saveErrorText}
          onRetrySave={retryAutosave}
        />
      ) : (
        <ExcelPanel
          dataLeger={dataLeger}
          fileName={excelFileName}
          diff={excelDiff}
          onDownload={handleDownloadTemplate}
          onUpload={handleFileUpload}
          onSave={handleRequestSimpanExcel}
          onReset={() => {
            setExcelRawRows([])
            setExcelDiff(null)
            setExcelFileName('')
          }}
          saving={savingExcel}
        />
      )}

      {/* Off-screen PDF Print Container */}
      {dataLeger?.siswa?.length && dataLeger?.kitab?.length ? (
        <div className="fixed -left-[10000px] top-0 print:static print:left-0">
          <LegerPdfView
            ref={pdfRef}
            kelasMeta={resolvedKelasMeta}
            semester={Number(selectedSemester)}
            kitab={dataLeger.kitab}
            siswa={dataLeger.siswa}
          />
        </div>
      ) : null}

      {/* Floating Autosave Status Pill */}
      {showFloatingSavePill && (
        <div className="fixed bottom-[calc(var(--sab,0px)+4.5rem)] right-4 z-40 pointer-events-none sm:bottom-6 sm:right-6">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 shadow-lg">
            {saveStatus === 'saving' && (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
                <span className="text-amber-700">Menyimpan otomatis…</span>
              </>
            )}
            {saveStatus === 'saved' && (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                <span className="text-emerald-700">Tersimpan otomatis</span>
              </>
            )}
            {saveStatus === 'error' && (
              <>
                <AlertCircle className="h-3.5 w-3.5 text-rose-600" />
                <span className="text-rose-700">Gagal menyimpan</span>
                <button
                  type="button"
                  onClick={retryAutosave}
                  className="ml-1 inline-flex items-center gap-1 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-black text-rose-700 hover:bg-rose-100"
                >
                  <RotateCcw className="h-3 w-3" /> Coba lagi
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Native <dialog> Confirmation Modal for Excel Overwrite Updates */}
      <ExcelUpdateConfirmDialog
        open={confirmUpdateOpen}
        diff={excelDiff}
        saving={savingExcel}
        onCancel={() => setConfirmUpdateOpen(false)}
        onConfirm={() => void executeExcelUpsert(true)}
      />
    </div>
  )
}

function SaveStatusBadge({
  status,
  errorText,
  onRetry,
}: {
  status: SaveStatus
  errorText?: string
  onRetry: () => void
}) {
  if (status === 'idle') return null
  if (status === 'saving') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Menyimpan…
      </span>
    )
  }
  if (status === 'saved') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700">
        <CheckCircle2 className="h-3.5 w-3.5" /> Tersimpan otomatis
      </span>
    )
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-bold text-rose-700"
      title={errorText || undefined}
    >
      <AlertCircle className="h-3.5 w-3.5" /> Gagal menyimpan
      <button
        type="button"
        onClick={onRetry}
        className="ml-1 underline underline-offset-2 hover:text-rose-900"
      >
        Coba lagi
      </button>
    </span>
  )
}

function LegerMatrix({
  dataLeger,
  updateLegerCell,
  applyBulkLegerKitab,
  onHitung,
  onExportExcel,
  onExportPdf,
  isCalculating,
  isExporting,
  saveStatus,
  saveErrorText,
  onRetrySave,
}: {
  dataLeger: LegerDataState | null
  updateLegerCell: (riwayatId: string, kitabCol: LegerKitabCol, value: string) => void
  applyBulkLegerKitab: (kitabCol: LegerKitabCol, value: string) => Promise<boolean>
  onHitung: () => void
  onExportExcel: () => void
  onExportPdf: () => void
  isCalculating: boolean
  isExporting: boolean
  saveStatus: SaveStatus
  saveErrorText: string
  onRetrySave: () => void
}) {
  if (!dataLeger) {
    return <EmptyState text="Pilih kelas lalu tampilkan data leger." />
  }
  const kitabCols = dataLeger.kitab || []
  if (!kitabCols.length) {
    return (
      <KitabGuruEmptyState text="Belum ada kitab yang di-assign untuk kelas dan marhalah ini di modul Pembagian Kitab Guru." />
    )
  }
  if (!dataLeger.siswa?.length) {
    return <EmptyState text="Belum ada santri aktif di kelas ini." />
  }

  return (
    <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-slate-50 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div>
            <div className="font-bold text-slate-800">Leger Matrix</div>
            <p className="text-xs text-slate-500">
              {kitabCols.length} kitab aktif (Kitab Guru) · Pembagi rata-rata: {kitabCols.length}
            </p>
          </div>
          <SaveStatusBadge status={saveStatus} errorText={saveErrorText} onRetry={onRetrySave} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onHitung}
            disabled={isCalculating || isExporting || !dataLeger.siswa.length}
            className="flex h-10 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            {isCalculating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
            Hitung
          </button>

          <ExportMenuButton
            disabled={isExporting || isCalculating || !dataLeger.siswa.length}
            isExporting={isExporting}
            onExportExcel={onExportExcel}
            onExportPdf={onExportPdf}
          />
        </div>
      </div>

      <div className="overflow-x-auto pb-4">
        <table className="w-full table-fixed border-collapse text-left text-xs">
          <thead className="sticky top-0 z-20 bg-slate-800 font-bold text-white shadow-sm">
            <tr>
              <th className="w-9 border border-slate-600 p-1 text-center md:sticky md:left-0 md:z-30 md:bg-slate-800">
                No
              </th>
              <th className="w-44 border border-slate-600 p-2 md:sticky md:left-9 md:z-30 md:bg-slate-800 md:shadow-[2px_0_5px_rgba(0,0,0,0.3)]">
                Nama Santri
              </th>
              {kitabCols.map(k => (
                <th key={k.id} className="relative h-44 w-13 border border-slate-600 p-1 align-bottom">
                  <div className="flex h-full w-full flex-col items-center justify-between gap-1">
                    <BulkColumnHeaderInput
                      label={k.nama}
                      onApply={val => applyBulkLegerKitab(k, val)}
                    />
                    <span className="[writing-mode:vertical-rl] rotate-180 whitespace-nowrap text-[11px] tracking-wide">
                      {k.nama}
                    </span>
                  </div>
                </th>
              ))}
              <th className="w-12 border border-slate-600 bg-orange-700 p-1 text-center">JML</th>
              <th className="w-13 border border-slate-600 bg-blue-700 p-1 text-center">RATA</th>
              <th className="w-12 border border-slate-600 bg-green-700 p-1 text-center">RANK</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {dataLeger.siswa.map((s, idx) => {
              const rankNum = typeof s.rank === 'number' ? s.rank : Number(s.rank)
              const isTop3 = Number.isInteger(rankNum) && rankNum >= 1 && rankNum <= 3
              return (
                <tr key={s.id} className="group hover:bg-yellow-50">
                  <td className="border p-1 text-center md:sticky md:left-0 md:z-10 md:bg-white md:group-hover:bg-yellow-50">
                    {idx + 1}
                  </td>
                  <td className="break-words border p-1.5 font-bold leading-tight text-slate-800 md:sticky md:left-9 md:z-10 md:bg-white md:shadow-[2px_0_5px_rgba(0,0,0,0.1)] md:group-hover:bg-yellow-50">
                    {s.nama}
                  </td>
                  {kitabCols.map(k => (
                    <td key={k.id} className="border p-0.5 text-center">
                      <input
                        inputMode="numeric"
                        type="text"
                        maxLength={3}
                        value={s.nilai[k.id] ?? ''}
                        onChange={e => updateLegerCell(s.riwayat_id, k, e.target.value)}
                        placeholder="-"
                        aria-label={`Nilai ${k.nama} untuk ${s.nama}`}
                        className="h-8 w-11 rounded border border-transparent bg-transparent px-0.5 text-center font-mono text-[11px] font-bold outline-none focus:border-blue-300 focus:bg-white focus:ring-2 focus:ring-blue-100"
                      />
                    </td>
                  ))}
                  <td className="border bg-orange-50 p-1 text-center font-bold tabular-nums text-orange-900">
                    {s.jumlah}
                  </td>
                  <td className="border bg-blue-50 p-1 text-center font-bold tabular-nums text-blue-900">
                    {Number(s.rata).toFixed(2)}
                  </td>
                  <td className="border bg-green-50 p-1 text-center font-bold tabular-nums text-green-900">
                    {isTop3 && <Trophy className="mr-1 inline h-3 w-3 text-yellow-500" />}
                    {s.rank}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function BulkColumnHeaderInput({
  label,
  onApply,
}: {
  label: string
  onApply: (value: string) => Promise<boolean>
}) {
  const [val, setVal] = useState('')
  const triggerApply = async () => {
    if (!val) return
    const applied = await onApply(val)
    if (applied) setVal('')
  }
  return (
    <div className="flex w-full flex-col items-center gap-0.5">
      <input
        inputMode="numeric"
        type="text"
        maxLength={3}
        value={val}
        onChange={e => setVal(sanitizeDigitNilai(e.target.value))}
        onKeyDown={e => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void triggerApply()
          }
        }}
        placeholder="Massal"
        title={`Isi nilai serentak untuk ${label}, lalu tekan Enter`}
        aria-label={`Set nilai massal ${label}`}
        className="h-6 w-11 rounded border border-slate-500 bg-slate-700 px-0.5 text-center font-mono text-[10px] font-bold text-white outline-none placeholder:text-[9px] placeholder:text-slate-400 focus:border-white focus:bg-slate-600"
      />
      {val && (
        <button
          type="button"
          onClick={() => void triggerApply()}
          title={`Terapkan ${val} ke seluruh kolom ${label}`}
          className="inline-flex h-4 w-11 items-center justify-center rounded bg-emerald-600 text-[9px] font-bold text-white hover:bg-emerald-500"
        >
          <Check className="h-2.5 w-2.5" />
        </button>
      )}
    </div>
  )
}

function ExportMenuButton({
  disabled,
  isExporting,
  onExportExcel,
  onExportPdf,
}: {
  disabled: boolean
  isExporting: boolean
  onExportExcel: () => void
  onExportPdf: () => void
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
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            if (!open && e.key === 'ArrowDown') {
              e.preventDefault()
              setOpen(true)
              requestAnimationFrame(() => focusItem(0))
            }
          }
        }}
        className="flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white shadow-sm hover:bg-emerald-800 disabled:opacity-50"
      >
        {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
        Export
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
          className="absolute right-0 top-full z-40 mt-1.5 w-64 origin-top-right overflow-hidden rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          <button
            ref={el => { itemRefs.current[0] = el }}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onExportExcel()
            }}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-emerald-50 focus:bg-emerald-50 focus:outline-none"
          >
            <div className="mt-0.5 rounded-lg bg-emerald-100 p-1.5 text-emerald-700">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-800">Export Excel (.xlsx)</div>
              <div className="text-[11px] text-slate-500">Terformat rapi dengan formula & statistik</div>
            </div>
          </button>

          <button
            ref={el => { itemRefs.current[1] = el }}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false)
              onExportPdf()
            }}
            className="flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-slate-50 focus:bg-slate-50 focus:outline-none"
          >
            <div className="mt-0.5 rounded-lg bg-rose-100 p-1.5 text-rose-700">
              <FileText className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-800">Export PDF (.pdf)</div>
              <div className="text-[11px] text-slate-500">Dokumen F4 landscape siap cetak</div>
            </div>
          </button>
        </div>
      )}
    </div>
  )
}

function PerKitabPanel({
  kitabPegangan,
  selectedPegangan,
  setSelectedPegangan,
  data,
  onUpdateCell,
  onApplyBulk,
  saveStatus,
  saveErrorText,
  onRetrySave,
}: {
  kitabPegangan: KitabPeganganOption[]
  selectedPegangan: string
  setSelectedPegangan: (val: string) => void
  data: PerKitabRow[]
  onUpdateCell: (riwayatId: string, val: string) => void
  onApplyBulk: (val: string) => Promise<boolean>
  saveStatus: SaveStatus
  saveErrorText: string
  onRetrySave: () => void
}) {
  const [bulkVal, setBulkVal] = useState('')

  if (!kitabPegangan.length) {
    return (
      <KitabGuruEmptyState text="Belum ada kitab untuk kelas dan marhalah ini. Atur dulu di modul Pembagian Kitab Guru." />
    )
  }

  const handleApplyBulk = async () => {
    if (!bulkVal) return
    const applied = await onApplyBulk(bulkVal)
    if (applied) setBulkVal('')
  }

  return (
    <div className="space-y-4 rounded-xl border bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0 flex-1">
          <label className="mb-1 block text-xs font-bold uppercase text-slate-500">Kitab Pegangan</label>
          <select
            value={selectedPegangan}
            onChange={e => setSelectedPegangan(e.target.value)}
            className="h-12 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold outline-none"
          >
            {kitabPegangan.map(item => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </div>
        <div className="pb-1">
          <SaveStatusBadge status={saveStatus} errorText={saveErrorText} onRetry={onRetrySave} />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-100 bg-blue-50 p-3">
        <div className="text-sm font-bold text-blue-900">Set nilai semua santri</div>
        <div className="flex items-center gap-2">
          <input
            inputMode="numeric"
            type="text"
            maxLength={3}
            value={bulkVal}
            onChange={e => setBulkVal(sanitizeDigitNilai(e.target.value))}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleApplyBulk()
              }
            }}
            placeholder="0–100"
            className="h-10 w-24 rounded-xl border border-blue-200 bg-white px-2 text-center text-sm font-black text-blue-700 outline-none focus:ring-2 focus:ring-blue-200"
          />
          <button
            type="button"
            disabled={!bulkVal}
            onClick={() => void handleApplyBulk()}
            className="h-10 rounded-xl bg-blue-600 px-3.5 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-40"
          >
            Terapkan
          </button>
        </div>
      </div>

      <div className="grid gap-3">
        {data.map((row, idx) => (
          <div
            key={row.riwayat_id}
            className="grid grid-cols-[1fr_84px] items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3"
          >
            <div className="min-w-0">
              <div className="break-words font-bold uppercase leading-tight text-slate-800">
                {idx + 1}. {row.nama}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">{row.nis}</div>
            </div>
            <input
              inputMode="numeric"
              type="text"
              maxLength={3}
              value={row.nilai ?? ''}
              onChange={e => onUpdateCell(row.riwayat_id, e.target.value)}
              placeholder="-"
              aria-label={`Nilai untuk ${row.nama}`}
              className="h-11 w-full rounded-xl border border-slate-200 bg-white px-2 text-center text-base font-black text-blue-700 outline-none focus:ring-2 focus:ring-blue-200"
            />
          </div>
        ))}
      </div>
    </div>
  )
}

function KepribadianPanel({
  data,
  onUpdateCell,
  applyBulkKepribadian,
  saveStatus,
  saveErrorText,
  onRetrySave,
}: {
  data: KepribadianRow[]
  onUpdateCell: (riwayatId: string, field: KepribadianFieldKey, value: KepribadianCode) => void
  applyBulkKepribadian: (field: KepribadianFieldKey, value: KepribadianCode) => void
  saveStatus: SaveStatus
  saveErrorText: string
  onRetrySave: () => void
}) {
  if (!data.length) return <EmptyState text="Pilih kelas untuk mengisi kepribadian." />
  return (
    <div className="overflow-hidden rounded-xl border bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50 px-4 py-3">
        <div>
          <div className="font-bold text-slate-800">Kepribadian A–E</div>
          <p className="text-xs text-slate-500">Perubahan predikat disimpan otomatis.</p>
        </div>
        <SaveStatusBadge status={saveStatus} errorText={saveErrorText} onRetry={onRetrySave} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="border-b bg-slate-50">
            <tr>
              <th className="w-12 px-3 py-2.5 text-center">No</th>
              <th className="min-w-[190px] px-3 py-2.5 text-left">Nama</th>
              {KEPRIBADIAN_FIELDS.map(f => (
                <th key={f.key} className="w-40 border-l px-2 py-2.5 text-center">
                  <div className="space-y-1">
                    <div>{f.label}</div>
                    <select
                      value=""
                      onChange={e => {
                        const val = e.target.value
                        if (!val) return
                        applyBulkKepribadian(f.key, val as KepribadianCode)
                      }}
                      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-blue-100"
                      title={`Set semua ${f.label}`}
                    >
                      <option value="">Massal…</option>
                      {KEPRIBADIAN_PREDIKAT.map(p => (
                        <option key={p.code} value={p.code}>
                          {p.code} - {p.description}
                        </option>
                      ))}
                    </select>
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {data.map((row, idx) => (
              <tr key={row.riwayat_id} className="hover:bg-blue-50/30">
                <td className="px-3 py-2.5 text-center font-mono text-slate-400">{idx + 1}</td>
                <td className="px-3 py-2.5">
                  <div className="font-bold uppercase text-slate-700">{row.nama}</div>
                  <div className="font-mono text-[10px] text-slate-400">{row.nis}</div>
                </td>
                {KEPRIBADIAN_FIELDS.map(f => (
                  <td key={f.key} className="border-l px-2 py-2">
                    <select
                      value={row[f.key] || 'B'}
                      onChange={e => onUpdateCell(row.riwayat_id, f.key, e.target.value as KepribadianCode)}
                      className="h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm font-bold outline-none focus:ring-2 focus:ring-blue-100"
                    >
                      {KEPRIBADIAN_PREDIKAT.map(p => (
                        <option key={p.code} value={p.code}>
                          {p.code} - {p.description}
                        </option>
                      ))}
                    </select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function CatatanPanel({
  data,
  onUpdateCell,
  saveStatus,
  saveErrorText,
  onRetrySave,
}: {
  data: CatatanRow[]
  onUpdateCell: (riwayatId: string, val: string) => void
  saveStatus: SaveStatus
  saveErrorText: string
  onRetrySave: () => void
}) {
  if (!data.length) return <EmptyState text="Pilih kelas untuk mengisi catatan wali." />
  return (
    <div className="rounded-xl border bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-slate-50 px-4 py-3">
        <div>
          <div className="font-bold text-slate-800">Catatan Wali Kelas</div>
          <p className="text-xs text-slate-500">Perubahan catatan disimpan otomatis setelah selesai mengetik.</p>
        </div>
        <SaveStatusBadge status={saveStatus} errorText={saveErrorText} onRetry={onRetrySave} />
      </div>
      <div className="grid gap-3 p-4">
        {data.map(row => (
          <div
            key={row.riwayat_id}
            className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 md:grid-cols-[220px_1fr]"
          >
            <div>
              <div className="font-bold text-slate-800">{row.nama}</div>
              <div className="font-mono text-xs text-slate-400">{row.nis}</div>
            </div>
            <textarea
              value={row.catatan_wali_kelas}
              onChange={e => onUpdateCell(row.riwayat_id, e.target.value)}
              placeholder="Tulis catatan perkembangan atau saran wali kelas..."
              className="min-h-[86px] w-full rounded-xl border border-slate-200 bg-white p-3 text-sm outline-none focus:ring-2 focus:ring-indigo-100"
            />
          </div>
        ))}
      </div>
    </div>
  )
}

function ExcelPanel({
  dataLeger,
  fileName,
  diff,
  onDownload,
  onUpload,
  onSave,
  onReset,
  saving,
}: {
  dataLeger: LegerDataState | null
  fileName: string
  diff: ExcelImportDiffResult | null
  onDownload: () => void
  onUpload: (e: ChangeEvent<HTMLInputElement>) => void
  onSave: () => void
  onReset: () => void
  saving: boolean
}) {
  const kitabCols = dataLeger?.kitab || []
  const hasErrors = (diff?.errors?.length ?? 0) > 0
  const hasActionableChanges = (diff?.inserts?.length ?? 0) + (diff?.updates?.length ?? 0) > 0

  return (
    <div className="space-y-4 rounded-xl border bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onDownload}
            disabled={!kitabCols.length}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-sm font-bold text-white disabled:opacity-50"
          >
            <Download className="h-4 w-4" /> Download Template Terisi
          </button>
          <label
            className={`flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 text-sm font-bold text-emerald-700 ${
              !kitabCols.length ? 'pointer-events-none opacity-50' : 'hover:bg-emerald-100'
            }`}
          >
            <Upload className="h-4 w-4" /> Upload Excel
            <input type="file" accept=".xlsx,.xls" onChange={onUpload} className="hidden" />
          </label>
          <button
            type="button"
            onClick={onSave}
            disabled={saving || !diff || hasErrors || !hasActionableChanges}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-green-600 px-4 text-sm font-bold text-white disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Simpan Import
          </button>
        </div>

        {diff && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <X className="h-3.5 w-3.5" /> Bersihkan Preview
          </button>
        )}
      </div>

      {dataLeger && !kitabCols.length && (
        <KitabGuruEmptyState text="Belum ada kitab yang di-assign untuk kelas ini di modul Pembagian Kitab Guru, sehingga template Excel belum bisa dibuat." />
      )}

      {diff ? (
        <div className="space-y-4">
          {fileName && (
            <div className="text-xs font-semibold text-slate-500">
              File diunggah: <span className="font-bold text-slate-800">{fileName}</span>
            </div>
          )}

          {/* Ringkasan Statistik Upsert */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <SummaryStat label="Santri Cocok" value={diff.matchedSantriCount} tone="slate" />
            <SummaryStat label="Nilai Baru" value={diff.inserts.length} tone="emerald" />
            <SummaryStat label="Nilai Berubah" value={diff.updates.length} tone="amber" />
            <SummaryStat label="Tidak Berubah" value={diff.unchangedCount} tone="slate" />
            <SummaryStat label="Kosong Diabaikan" value={diff.skippedEmptyCount} tone="blue" />
            <SummaryStat label="Error Validasi" value={diff.errors.length} tone={diff.errors.length ? 'rose' : 'slate'} />
          </div>

          {diff.errors.length > 0 && (
            <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
              <p className="mb-1.5 flex items-center gap-1.5 font-bold">
                <AlertCircle className="h-4 w-4" /> Ditemukan {diff.errors.length} kesalahan data (import ditahan):
              </p>
              <ul className="list-disc space-y-0.5 pl-5">
                {diff.errors.slice(0, 10).map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
                {diff.errors.length > 10 && <li>… dan {diff.errors.length - 10} error lainnya.</li>}
              </ul>
            </div>
          )}

          {diff.warnings.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
              <p className="mb-1 font-bold">Catatan Kolom:</p>
              <ul className="list-disc space-y-0.5 pl-5">
                {diff.warnings.slice(0, 6).map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Rincian Nilai yang Berubah */}
          {diff.updates.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-amber-200 bg-amber-50/50">
              <div className="flex items-center justify-between border-b border-amber-200 bg-amber-100/70 px-4 py-2.5 text-xs font-bold text-amber-950">
                <span className="flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  Rincian Nilai yang Berubah ({diff.updates.length} sel — butuh konfirmasi sebelum update)
                </span>
              </div>
              <div className="max-h-56 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-amber-50 text-amber-900">
                    <tr>
                      <th className="border-b border-amber-200 px-3 py-2 text-left">Santri</th>
                      <th className="border-b border-amber-200 px-3 py-2 text-left">Kolom</th>
                      <th className="border-b border-amber-200 px-3 py-2 text-center">Nilai Lama</th>
                      <th className="border-b border-amber-200 px-3 py-2 text-center">Nilai Baru</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-amber-100 bg-white">
                    {diff.updates.slice(0, 40).map((u, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5 font-semibold text-slate-800">
                          {u.nama} <span className="font-mono text-[10px] text-slate-400">({u.nis})</span>
                        </td>
                        <td className="px-3 py-1.5 text-slate-700">{u.kolom}</td>
                        <td className="px-3 py-1.5 text-center font-mono text-slate-500">{u.nilaiLama}</td>
                        <td className="px-3 py-1.5 text-center font-mono font-bold text-amber-800">
                          {u.nilaiBaru}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {diff.updates.length > 40 && (
                  <p className="border-t border-amber-200 bg-amber-50 px-3 py-2 text-center text-[11px] text-amber-800">
                    … dan {diff.updates.length - 40} perubahan lainnya.
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Preview Seluruh Kolom */}
          <div className="overflow-auto rounded-xl border">
            <table className="w-full min-w-[720px] whitespace-nowrap text-xs">
              <thead className="sticky top-0 bg-slate-100">
                <tr>
                  <th className="border-b px-3 py-2.5 text-left">NIS</th>
                  <th className="border-b px-3 py-2.5 text-left">Santri</th>
                  {kitabCols.map(k => (
                    <th key={k.id} className="border-b px-3 py-2.5 text-center">
                      {k.nama}
                    </th>
                  ))}
                  <th className="border-b px-3 py-2.5 text-center">Akhlak</th>
                  <th className="border-b px-3 py-2.5 text-left">Catatan</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {diff.previewRows.slice(0, 40).map((row, idx) => (
                  <tr key={idx} className={!row.matched ? 'bg-rose-50' : undefined}>
                    <td className="px-3 py-2 font-mono text-slate-600">{row.nis}</td>
                    <td className="px-3 py-2 font-bold text-slate-800">{row.nama}</td>
                    {kitabCols.map(k => {
                      const cell = row.nilai[k.id]
                      if (!cell) {
                        return (
                          <td key={k.id} className="px-3 py-2 text-center text-slate-400">
                            -
                          </td>
                        )
                      }
                      if (cell.status === 'insert') {
                        return (
                          <td key={k.id} className="bg-emerald-50 px-3 py-2 text-center font-mono font-bold text-emerald-700" title="Nilai baru">
                            {cell.value}
                          </td>
                        )
                      }
                      if (cell.status === 'update') {
                        return (
                          <td key={k.id} className="bg-amber-50 px-3 py-2 text-center font-mono font-bold text-amber-800" title={`Sebelumnya: ${cell.oldValue}`}>
                            {cell.oldValue} → {cell.value}
                          </td>
                        )
                      }
                      if (cell.status === 'error') {
                        return (
                          <td key={k.id} className="bg-rose-100 px-3 py-2 text-center font-mono font-bold text-rose-800">
                            {cell.raw || 'ERR'}
                          </td>
                        )
                      }
                      if (cell.status === 'skipped-empty') {
                        return (
                          <td key={k.id} className="px-3 py-2 text-center font-mono text-slate-400" title={`Kosong di Excel — nilai lama (${cell.oldValue}) dipertahankan`}>
                            ({cell.oldValue})
                          </td>
                        )
                      }
                      return (
                        <td key={k.id} className="px-3 py-2 text-center font-mono text-slate-600">
                          {cell.value ?? '-'}
                        </td>
                      )
                    })}
                    <td className="px-3 py-2 text-center font-bold text-slate-700">
                      {row.kepribadian?.kedisiplinan?.status === 'update'
                        ? `${row.kepribadian.kedisiplinan.oldValue}→${row.kepribadian.kedisiplinan.value}`
                        : row.kepribadian?.kedisiplinan?.value || '-'}
                    </td>
                    <td className="max-w-[220px] truncate px-3 py-2 italic text-slate-600">
                      {row.catatan.status === 'update'
                        ? `${row.catatan.oldValue} → ${row.catatan.value}`
                        : row.catatan.value || '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {diff.previewRows.length > 40 && (
              <div className="border-t bg-slate-50 px-3 py-2 text-center text-xs text-slate-500">
                Menampilkan 40 dari {diff.previewRows.length} baris.
              </div>
            )}
          </div>
        </div>
      ) : (
        <EmptyState text="Download template terisi untuk melihat nilai saat ini, lalu upload file Excel jika ada pembaruan." />
      )}
    </div>
  )
}

function SummaryStat({
  label,
  value,
  tone,
}: {
  label: string
  value: number
  tone: 'slate' | 'emerald' | 'amber' | 'blue' | 'rose'
}) {
  const styles: Record<typeof tone, string> = {
    slate: 'border-slate-200 bg-slate-50 text-slate-800',
    emerald: 'border-emerald-200 bg-emerald-50 text-emerald-800',
    amber: 'border-amber-200 bg-amber-50 text-amber-800',
    blue: 'border-blue-200 bg-blue-50 text-blue-800',
    rose: 'border-rose-200 bg-rose-50 text-rose-800',
  }
  return (
    <div className={`rounded-xl border px-3 py-2.5 ${styles[tone]}`}>
      <div className="text-[11px] font-semibold opacity-80">{label}</div>
      <div className="mt-0.5 text-lg font-black tabular-nums">{value}</div>
    </div>
  )
}

function ExcelUpdateConfirmDialog({
  open,
  diff,
  saving,
  onCancel,
  onConfirm,
}: {
  open: boolean
  diff: ExcelImportDiffResult | null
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
              Konfirmasi Pembaruan Nilai dari Excel
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Ditemukan <span className="font-bold text-amber-800">{updates.length} nilai berubah</span>
              {insertsCount > 0 ? ` dan ${insertsCount} nilai baru` : ''}. Nilai lama akan ditimpa jika dilanjutkan.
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
              <th className="border-b px-3 py-2 text-left">Santri</th>
              <th className="border-b px-3 py-2 text-left">Kolom</th>
              <th className="border-b px-3 py-2 text-center">Lama</th>
              <th className="border-b px-3 py-2 text-center">Baru</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {updates.slice(0, 50).map((u, idx) => (
              <tr key={idx}>
                <td className="px-3 py-2 font-semibold text-slate-800">
                  {u.nama} <span className="font-mono text-[10px] text-slate-400">({u.nis})</span>
                </td>
                <td className="px-3 py-2 text-slate-600">{u.kolom}</td>
                <td className="px-3 py-2 text-center font-mono text-slate-500">{u.nilaiLama}</td>
                <td className="px-3 py-2 text-center font-mono font-bold text-amber-800">{u.nilaiBaru}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {updates.length > 50 && (
          <p className="mt-3 text-center text-xs text-slate-500">
            … dan {updates.length - 50} perubahan nilai lainnya.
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
          Ya, Perbarui & Simpan
        </button>
      </div>
    </dialog>
  )
}

function KitabGuruEmptyState({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center shadow-sm">
      <div className="rounded-full bg-slate-100 p-3 text-slate-500">
        <BookOpen className="h-7 w-7" />
      </div>
      <p className="max-w-md text-sm font-medium text-slate-600">{text}</p>
      <Link
        href="/dashboard/master/guru-kitab"
        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
      >
        Atur di Pembagian Kitab Guru
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  )
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="rounded-xl border bg-white py-16 text-center text-sm font-medium italic text-slate-400 shadow-sm">
      {text}
    </div>
  )
}
