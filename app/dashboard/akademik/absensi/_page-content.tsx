'use client'

import React, { useState, useEffect, useMemo, useRef } from 'react'
import { useAutosave, AutosaveIndicator } from '@/lib/hooks/use-autosave'
import { getKelasList, getAbsensiData, simpanAbsensi, getAbsensiGlobalA, getAsramaList, getMarhalahList } from './actions'
import { Calendar, Loader2, Trash2, FileSpreadsheet, X, Filter, ChevronDown, Smartphone, Table2, Search } from 'lucide-react'
import { format } from 'date-fns'
import { id } from 'date-fns/locale'
import { toast } from 'sonner' // IMPORT WAJIB

// Tipe Data untuk Navigasi Grid
type SessionType = 'shubuh' | 'ashar' | 'maghrib'
const SESSIONS: SessionType[] = ['shubuh', 'ashar', 'maghrib']
type InputMode = 'table' | 'mobile'

const STATUS_CYCLE = ['H', 'A', 'I', 'S'] as const
const SESSION_LABEL: Record<SessionType, string> = { shubuh: 'S', ashar: 'A', maghrib: 'M' }

type AbsensiPending =
  | { type: 'row'; row: { riwayat_id: string; tanggal: string; shubuh: string; ashar: string; maghrib: string } }
  | { type: 'libur'; item: { tanggal: string; sesi: SessionType; is_libur: boolean } }

export default function AbsensiPage() {
  const [kelasList, setKelasList] = useState<any[]>([])
  const [asramaList, setAsramaList] = useState<string[]>([])
  const [marhalahList, setMarhalahList] = useState<any[]>([])
  
  const [selectedKelas, setSelectedKelas] = useState('')
  const [selectedAsrama, setSelectedAsrama] = useState('')
  const [selectedMarhalah, setSelectedMarhalah] = useState('')
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0])
  
  const [dataSantri, setDataSantri] = useState<any[]>([])
  const [gridData, setGridData] = useState<Record<string, any>>({})
  const [columnLiburMap, setColumnLiburMap] = useState<Record<string, boolean>>({})
  
  const [loading, setLoading] = useState(false)
  // Salinan sinkron gridData: handler membangun payload dari sini (bukan dari state yang bisa basi).
  const gridRef = useRef<Record<string, any>>({})

  // Simpan otomatis (debounce + batch) — tidak ada tombol Simpan.
  const autosave = useAutosave<AbsensiPending>({
    save: async (items) => {
      const rows = items.flatMap(i => (i.type === 'row' ? [i.row] : []))
      const libur = items.flatMap(i => (i.type === 'libur' ? [i.item] : []))
      const res = await simpanAbsensi(rows, libur)
      if (res?.error) {
        // Error dari server (mis. periode sudah final) tidak akan berhasil bila diulang.
        toast.error('Absensi tidak tersimpan', { description: res.error })
      }
      return true
    },
  })

  const [showExportModal, setShowExportModal] = useState(false)
  const [exportSortBy, setExportSortBy] = useState<'asrama' | 'kelas'>('asrama')
  const [hasLoaded, setHasLoaded] = useState(false)
  const [inputMode, setInputMode] = useState<InputMode>('table')
  const [mobileSearch, setMobileSearch] = useState('')

  // Pecah value Kelas: "kelasId" biasa, atau "kelasId::L/P" untuk Mutawassithah putra/putri
  const { kelasId, kelasGender } = useMemo(() => {
    const parts = selectedKelas.split('::')
    if (parts.length === 2 && (parts[1] === 'L' || parts[1] === 'P')) {
      return { kelasId: parts[0], kelasGender: parts[1] as 'L' | 'P' }
    }
    return { kelasId: selectedKelas, kelasGender: '' }
  }, [selectedKelas])

  // Opsi dropdown Kelas: khusus marhalah Mutawassithah dipecah Putra (PA) & Putri (PI)
  const kelasOptions = useMemo(() => {
    const isMutawassithah = (marhalahId: unknown) =>
      marhalahList.some(m => String(m.id) === String(marhalahId) && /mutawassithah/i.test(m.nama))
    return kelasList
      .filter(k => !selectedMarhalah || k.marhalah_id == selectedMarhalah)
      .flatMap((k: { id: string; nama_kelas: string; marhalah_id: string }) => {
        if (!isMutawassithah(k.marhalah_id)) return [{ id: k.id, label: k.nama_kelas }]
        return [
          { id: `${k.id}::L`, label: `${k.nama_kelas} (PA)` },
          { id: `${k.id}::P`, label: `${k.nama_kelas} (PI)` },
        ]
      })
  }, [kelasList, marhalahList, selectedMarhalah])

  // 1. Load Data Master
  useEffect(() => {
    getKelasList().then(setKelasList)
    getAsramaList().then(setAsramaList)
    getMarhalahList().then(setMarhalahList)
  }, [])

  useEffect(() => {
    const saved = window.localStorage.getItem('absensi-input-mode')
    if (saved === 'table' || saved === 'mobile') setInputMode(saved)
  }, [])

  const changeInputMode = (mode: InputMode) => {
    setInputMode(mode)
    window.localStorage.setItem('absensi-input-mode', mode)
  }

  // 2. Load Data Utama
  const loadData = () => {
    setLoading(true)
    const loadToast = toast.loading("Memuat data absensi...")

    // Pastikan perubahan terakhir sudah tersimpan sebelum data diambil ulang.
    autosave.flush().then(() => getAbsensiData(selectedDate, { 
      kelasId: kelasId, 
      asrama: selectedAsrama, 
      marhalahId: selectedMarhalah,
      jenisKelamin: kelasGender || undefined
    })).then((data: any) => {
      setDataSantri(data.santri || [])
      
      const grid: Record<string, any> = {}
      if (data.absensi) {
        data.absensi.forEach((row: any) => {
          if (!grid[row.riwayat_pendidikan_id]) grid[row.riwayat_pendidikan_id] = {}
          grid[row.riwayat_pendidikan_id][row.tanggal] = {
            shubuh: row.shubuh === 'L' ? 'H' : row.shubuh,
            ashar: row.ashar === 'L' ? 'H' : row.ashar,
            maghrib: row.maghrib === 'L' ? 'H' : row.maghrib
          }
        })
      }
      gridRef.current = grid
      setGridData(grid)
      const nextLiburMap: Record<string, boolean> = {}
      ;(data.libur || []).forEach((item: { tanggal: string; sesi: SessionType }) => {
        nextLiburMap[`${item.tanggal}-${item.sesi}`] = true
      })
      setColumnLiburMap(nextLiburMap)
      setLoading(false)
      setHasLoaded(true)
      toast.dismiss(loadToast)
    }).catch((err: any) => {
      setLoading(false)
      toast.dismiss(loadToast)
      toast.error('Gagal memuat data absensi', { description: err?.message ?? 'Terjadi kesalahan saat memuat data' })
    })
  }

  useEffect(() => {
    if (hasLoaded) {
      loadData()
    }
  }, [selectedKelas, selectedAsrama, selectedMarhalah, selectedDate])

  // Helper: Generate Array 7 Hari (Rabu - Selasa)
  const getDaysArray = () => {
    const d = new Date(selectedDate)
    const day = d.getDay()
    const diff = (day < 3 ? day + 7 : day) - 3
    d.setDate(d.getDate() - diff)
    
    const days = []
    for (let i = 0; i < 7; i++) {
      const current = new Date(d)
      current.setDate(d.getDate() + i)
      days.push({
        dateStr: current.toISOString().split('T')[0],
        label: format(current, 'EEEE', { locale: id }), // Senin, Selasa, dst
        shortDate: format(current, 'dd/MM')
      })
    }
    return days
  }

  const days = getDaysArray()

  // LOGIKA LIBUR PESANTREN
  const isHoliday = (dayName: string, session: SessionType) => {
    const d = dayName.toLowerCase()
    if (d === 'selasa' && session === 'maghrib') return true
    if (d === 'kamis' && session === 'maghrib') return true
    if (d === 'jumat' && (session === 'shubuh' || session === 'ashar')) return true
    return false
  }

  const getApplicableSantriIds = (dateStr: string, session: SessionType) => {
    const day = days.find(item => item.dateStr === dateStr)
    if (!day || isHoliday(day.label, session)) return []
    return dataSantri.map(s => String(s.id))
  }

  const isColumnLibur = (dateStr: string, session: SessionType) => {
    return Boolean(columnLiburMap[`${dateStr}-${session}`])
  }

  // Handler: Ubah Nilai Sel
  const handleCellChange = (santriId: string, dateStr: string, session: SessionType, value: string) => {
    const upperVal = value.toUpperCase()
    if (!['H', 'S', 'I', 'A', ''].includes(upperVal)) return

    const prev = gridRef.current
    const nextRow = {
      ...(prev[santriId]?.[dateStr] || { shubuh: 'H', ashar: 'H', maghrib: 'H' }),
      [session]: upperVal || 'H',
    }
    gridRef.current = { ...prev, [santriId]: { ...prev[santriId], [dateStr]: nextRow } }
    setGridData(gridRef.current)
    queueRow(santriId, dateStr, nextRow)
  }

  const queueRow = (santriId: string, dateStr: string, row: any) => {
    // Selalu kirim ke server — server yang memutuskan upsert atau hapus (semua H = hapus).
    autosave.mark(`row:${santriId}|${dateStr}`, {
      type: 'row',
      row: {
        riwayat_id: santriId,
        tanggal: dateStr,
        shubuh: row?.shubuh || 'H',
        ashar: row?.ashar || 'H',
        maghrib: row?.maghrib || 'H',
      },
    })
  }

  const toggleColumnLibur = (dateStr: string, session: SessionType) => {
    if (getApplicableSantriIds(dateStr, session).length === 0) return
    const key = `${dateStr}-${session}`
    const nextLibur = !columnLiburMap[key]
    autosave.mark(`libur:${key}`, { type: 'libur', item: { tanggal: dateStr, sesi: session, is_libur: nextLibur } })
    setColumnLiburMap(prev => ({
      ...prev,
      [key]: nextLibur,
    }))
  }

  const cycleCellValue = (santriId: string, dateStr: string, session: SessionType) => {
    const current = gridData[santriId]?.[dateStr]?.[session] || 'H'
    const index = STATUS_CYCLE.indexOf(current as any)
    const next = STATUS_CYCLE[(index + 1) % STATUS_CYCLE.length]
    handleCellChange(santriId, dateStr, session, next)
  }

  // Handler: Isi Satu Baris Full (A/S/I/H)
  const handleFillRow = (santriId: string, value: string) => {
    const prev = gridRef.current
    const currentSantriData = prev[santriId] ? JSON.parse(JSON.stringify(prev[santriId])) : {}
    days.forEach(day => {
      if (!currentSantriData[day.dateStr]) {
        currentSantriData[day.dateStr] = { shubuh: 'H', ashar: 'H', maghrib: 'H' }
      }
      SESSIONS.forEach(session => {
        if (!isHoliday(day.label, session)) {
          currentSantriData[day.dateStr][session] = value
        }
      })
      queueRow(santriId, day.dateStr, currentSantriData[day.dateStr])
    })
    gridRef.current = { ...prev, [santriId]: currentSantriData }
    setGridData(gridRef.current)
    
    // Feedback visual kecil
    toast.success(`Set ${value === 'H' ? 'Reset' : value} seminggu`, { duration: 1000 })
  }

  const filteredMobileSantri = useMemo(() => {
    const q = mobileSearch.trim().toLowerCase()
    if (!q) return dataSantri
    return dataSantri.filter(s =>
      String(s.nama_lengkap || '').toLowerCase().includes(q) ||
      String(s.nis || '').toLowerCase().includes(q) ||
      String(s.asrama || '').toLowerCase().includes(q) ||
      String(s.kamar || '').toLowerCase().includes(q)
    )
  }, [dataSantri, mobileSearch])

  // LOGIKA NAVIGASI KEYBOARD
  const getTotalActiveSessions = () => {
    let count = 0;
    days.forEach(day => {
        SESSIONS.forEach(session => {
            if (!isHoliday(day.label, session)) count++;
        });
    });
    return count;
  };

  const handleKeyDown = (e: React.KeyboardEvent, currentRow: number, currentCol: number) => {
    const totalRows = dataSantri.length
    const totalCols = getTotalActiveSessions()
    
    let nextRow = currentRow
    let nextCol = currentCol

    if (e.key === 'ArrowRight') nextCol++
    else if (e.key === 'ArrowLeft') nextCol--
    else if (e.key === 'ArrowDown') nextRow++
    else if (e.key === 'ArrowUp') nextRow--
    else return 

    e.preventDefault() 

    const findNextValidCell = (r: number, c: number, direction: 'fwd' | 'bwd' | 'vertical'): HTMLElement | null => {
      if (r < 0 || r >= totalRows || c < 0 || c >= totalCols) return null
      const el = document.getElementById(`cell-${r}-${c}`) as HTMLInputElement
      if (el && !el.disabled) return el
      if (direction === 'fwd') return findNextValidCell(r, c + 1, 'fwd')
      if (direction === 'bwd') return findNextValidCell(r, c - 1, 'bwd')
      return findNextValidCell(direction === 'vertical' ? (e.key === 'ArrowDown' ? r + 1 : r - 1) : r, c, 'vertical')
    }

    let direction: 'fwd' | 'bwd' | 'vertical' = 'vertical'
    if (e.key === 'ArrowRight') direction = 'fwd'
    if (e.key === 'ArrowLeft') direction = 'bwd'

    const target = findNextValidCell(nextRow, nextCol, direction)
    if (target) {
      target.focus(); 
      (target as HTMLInputElement).select()
    }
  }

  const handleClassChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
      setSelectedKelas(e.target.value)
  }

  const handleMarhalahChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
      setSelectedMarhalah(e.target.value)
      setSelectedKelas('') // Reset kelas jika marhalah ganti
  }

  const handleAsramaChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
      setSelectedAsrama(e.target.value)
  }

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      setSelectedDate(e.target.value)
  }

  // Handler: Export Excel
  const handleExportExcel = async () => {
    if (dataSantri.length === 0) return

    const exportToast = toast.loading("Menyiapkan file Excel...")
    try {
      const XLSX = await import('xlsx')
      
      // 1. Persiapkan Header
      const headers = [
        "Nama Santri", 
        "Asrama", 
        "Kamar", 
        "Kelas Pesantren", 
        "Sekolah", 
        "Kelas Sekolah"
      ]
      
      // Tambah header sesi absensi yang aktif
      const activeSessions: { dateStr: string, session: SessionType, label: string }[] = []
      
      days.forEach(day => {
        SESSIONS.forEach(session => {
          if (!isHoliday(day.label, session)) {
            activeSessions.push({ 
              dateStr: day.dateStr, 
              session, 
              label: `${day.label} ${session.charAt(0).toUpperCase() + session.slice(1)}`
            })
          }
        })
      })

      headers.push(...activeSessions.map(s => s.label))

      // 2. Persiapkan Data
      const rows = dataSantri.map(s => {
        const rowData: any[] = [
          s.nama_lengkap,
          s.asrama || '-',
          s.kamar || '-',
          s.kelas_pesantren || '-',
          s.sekolah || '-',
          s.kelas_sekolah || '-'
        ]
        
        const santriGrid = gridData[s.id] || {}
        
        activeSessions.forEach(as => {
          const val = santriGrid[as.dateStr]?.[as.session] || 'H'
          // Sesuai permintaan: Alfa ditulis A. Yang lain (H) dikosongkan agar bersih.
          rowData.push(val === 'H' ? '' : val)
        })
        
        return rowData
      })

      // 3. Generate Sheet
      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
      
      // Auto-width
      const colWidths = headers.map((h, i) => {
        const maxLen = Math.max(
          h.length,
          ...rows.map(r => String(r[i] || '').length)
        )
        return { wch: maxLen + 2 }
      })
      ws['!cols'] = colWidths

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, "Absensi")
      
      const tglAwal = days[0].dateStr.split('-').reverse().join('-')
      const tglAkhir = days[6].dateStr.split('-').reverse().join('-')
      const fileName = `Absensi_${dataSantri[0]?.kelas_pesantren || 'Kelas'}_${tglAwal}_sd_${tglAkhir}.xlsx`
      XLSX.writeFile(wb, fileName)
      
      toast.success("Berhasil export ke Excel")
    } catch (error) {
      console.error(error)
      toast.error("Gagal export ke Excel")
    } finally {
      toast.dismiss(exportToast)
    }
  }

  // Handler: Export Global (Khusus Alfa)
  const handleExportGlobalA = async () => {
    const exportToast = toast.loading("Mengambil data rekap global...")
    try {
      const { santri, absensi } = await getAbsensiGlobalA(selectedDate)
      
      if (!santri.length) {
        toast.info("Tidak ditemukan santri dengan Alfa (A) di pekan ini.")
        return
      }

      // Sortir data
      const sortedSantri = [...santri].sort((a, b) => {
        if (exportSortBy === 'asrama') {
          const compAsrama = (a.asrama || '').localeCompare(b.asrama || '')
          if (compAsrama !== 0) return compAsrama
          const compKamar = (a.kamar || '').localeCompare(b.kamar || '', undefined, { numeric: true })
          if (compKamar !== 0) return compKamar
          return a.nama_lengkap.localeCompare(b.nama_lengkap)
        } else {
          const compKelas = (a.kelas_pesantren || '').localeCompare(b.kelas_pesantren || '', undefined, { numeric: true })
          if (compKelas !== 0) return compKelas
          return a.nama_lengkap.localeCompare(b.nama_lengkap)
        }
      })

      const XLSX = await import('xlsx')
      const headers = ["Nama Santri", "Asrama", "Kamar", "Kelas Pesantren", "Sekolah", "Kelas Sekolah"]
      const activeSessions: { dateStr: string, session: SessionType, label: string }[] = []
      
      days.forEach(day => {
        SESSIONS.forEach(session => {
          if (!isHoliday(day.label, session)) {
            activeSessions.push({ 
              dateStr: day.dateStr, 
              session, 
              label: `${day.label} ${session.charAt(0).toUpperCase() + session.slice(1)}`
            })
          }
        })
      })
      headers.push(...activeSessions.map(s => s.label))

      const rows = sortedSantri.map(s => {
        const rowData = [s.nama_lengkap, s.asrama || '-', s.kamar || '-', s.kelas_pesantren || '-', s.sekolah || '-', s.kelas_sekolah || '-']
        const santriGrid = absensi[s.id] || {}
        activeSessions.forEach(as => {
          const val = santriGrid[as.dateStr]?.[as.session] || 'H'
          rowData.push(val === 'H' ? '' : val)
        })
        return rowData
      })

      const ws = XLSX.utils.aoa_to_sheet([headers, ...rows])
      ws['!cols'] = headers.map((h, i) => ({ wch: Math.max(h.length, ...rows.map(r => String(r[i] || '').length)) + 2 }))

      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, "Rekap Alfa Mingguan")
      
      const tglAwal = days[0].dateStr.split('-').reverse().join('-')
      const tglAkhir = days[6].dateStr.split('-').reverse().join('-')
      const fileName = `Rekap_Alfa_Global_${tglAwal}_sd_${tglAkhir}.xlsx`
      
      XLSX.writeFile(wb, fileName)
      toast.success(`Berhasil export ${santri.length} santri bermasalah.`)
    } catch (e) {
      console.error(e)
      toast.error("Gagal export rekap global")
    } finally {
      toast.dismiss(exportToast)
    }
  }

  // Generate Kolom Header secara Flat untuk kalkulasi Index
  let colCounter = 0;

  return (
    <div className="space-y-6">
      {/* HEADER UTAMA */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold text-slate-900 tracking-tight">Absensi Pengajian</h1>
          <p className="text-slate-500 mt-1">Input absensi mingguan (rapel) santri</p>
        </div>
        
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex gap-1 bg-slate-100 p-1 rounded-2xl border border-slate-200">
            <button
              onClick={() => changeInputMode('table')}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold transition-all ${
                inputMode === 'table' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Table2 className="w-4 h-4" />
              Tabel
            </button>
            <button
              onClick={() => changeInputMode('mobile')}
              className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold transition-all ${
                inputMode === 'mobile' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              HP
            </button>
          </div>
          <AutosaveIndicator status={autosave.status} pendingCount={autosave.pendingCount} onRetry={() => void autosave.flush()} />
        </div>
      </div>

      <div className="bg-white p-6 rounded-xl border shadow-sm space-y-6">
        <div className="flex items-center gap-2 text-slate-700">
          <Filter className="w-4 h-4" />
          <span className="text-sm font-bold">Filter Data</span>
        </div>

          <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-500 block mb-1 uppercase tracking-wider">Marhalah</label>
              <div className="relative">
                <select 
                  className="w-full pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-lg outline-none appearance-none text-sm text-slate-700 cursor-pointer transition-all hover:border-slate-300"
                  value={selectedMarhalah}
                  onChange={handleMarhalahChange}
                >
                  <option value="">Semua Marhalah</option>
                  {marhalahList.map(m => <option key={m.id} value={m.id}>{m.nama}</option>)}
                </select>
                <ChevronDown className="absolute right-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 block mb-1 uppercase tracking-wider">Kelas</label>
              <div className="relative">
                <select 
                  className="w-full pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-lg outline-none appearance-none text-sm text-slate-700 cursor-pointer transition-all hover:border-slate-300"
                  value={selectedKelas}
                  onChange={handleClassChange}
                >
                  <option value="">Semua Kelas</option>
                  {kelasOptions.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select>
                <ChevronDown className="absolute right-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />
              </div>
              {kelasGender && (
                <p className="text-[10px] font-bold mt-1 text-green-600">
                  Input {kelasGender === 'L' ? 'Putra (PA)' : 'Putri (PI)'} — data tersimpan di kelas yang sama.
                </p>
              )}
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 block mb-1 uppercase tracking-wider">Asrama</label>
              <div className="relative">
                <select 
                  className="w-full pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-lg outline-none appearance-none text-sm text-slate-700 cursor-pointer transition-all hover:border-slate-300"
                  value={selectedAsrama}
                  onChange={handleAsramaChange}
                >
                  <option value="">Semua Asrama</option>
                  {asramaList.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
                <ChevronDown className="absolute right-3 top-2.5 w-4 h-4 text-slate-400 pointer-events-none" />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 block mb-1 uppercase tracking-wider">Tanggal Pekan</label>
              <input 
                  type="date" 
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-lg outline-none text-sm text-slate-700 transition-all hover:border-slate-300"
                  value={selectedDate}
                  onChange={handleDateChange}
              />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-slate-100">
           <div className="flex items-center gap-2 text-sm font-medium text-slate-500">
            <Calendar className="w-4 h-4 text-green-600" />
            <span>Pekan Ini: <span className="font-bold text-slate-800">{days[0].shortDate} — {days[6].shortDate}</span></span>
          </div>

          <div className="flex items-center gap-2">
            <button 
              onClick={() => setShowExportModal(true)} 
              className="px-4 py-2 bg-rose-600 text-white rounded-lg flex items-center gap-2 hover:bg-rose-700 transition-colors text-sm font-bold"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Rekap Alfa (Global)
            </button>
            <button 
              onClick={handleExportExcel} 
              disabled={loading || dataSantri.length === 0}
              className="px-4 py-2 bg-green-600 text-white rounded-lg flex items-center gap-2 hover:bg-green-700 disabled:opacity-50 transition-colors text-sm font-bold"
            >
              <FileSpreadsheet className="w-4 h-4" />
              Export Excel
            </button>
          </div>
        </div>
      </div>

      {hasLoaded && inputMode === 'mobile' && dataSantri.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-3 space-y-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              value={mobileSearch}
              onChange={e => setMobileSearch(e.target.value)}
              placeholder="Cari santri, NIS, asrama, kamar..."
              className="w-full pl-9 pr-3 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span className="font-bold text-slate-700">{filteredMobileSantri.length}</span>
            <span>dari {dataSantri.length} santri</span>
            <span className="ml-auto">Tap: H → A → I → S</span>
          </div>
        </div>
      )}

      {!hasLoaded ? (
        <div className="text-center py-20 bg-white rounded-xl border shadow-sm flex flex-col items-center justify-center gap-4">
          <Calendar className="w-16 h-16 text-slate-200" />
          <div>
            <h3 className="text-xl font-bold text-slate-800">Siap Absen?</h3>
            <p className="text-slate-500 text-sm">Pilih filter di atas lalu klik tombol di bawah untuk menampilkan daftar santri.</p>
          </div>
          <button 
            onClick={loadData}
            className="bg-green-600 text-white px-8 py-3 rounded-xl font-bold shadow hover:bg-green-700 active:scale-95 transition-all"
          >
            Tampilkan Daftar Santri
          </button>
        </div>
      ) : loading ? (
        <div className="text-center py-12 flex flex-col items-center justify-center">
          <Loader2 className="w-12 h-12 animate-spin text-green-600 mb-4 opacity-50"/>
          <p className="text-slate-500 font-medium animate-pulse">Menyiapkan data absensi...</p>
        </div>
      ) : dataSantri.length === 0 ? (
        <div className="text-center py-20 bg-slate-50 rounded-[2rem] border border-dashed border-slate-200">
          <Calendar className="w-16 h-16 text-slate-200 mx-auto mb-4"/>
          <h3 className="text-lg font-bold text-slate-400">Tidak Ada Data</h3>
          <p className="text-slate-400 text-sm max-w-xs mx-auto mt-1">
            Tidak ditemukan santri yang sesuai dengan kriteria filter yang Anda pilih.
          </p>
        </div>
      ) : (
        <>
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4 space-y-3">
            <div>
              <p className="text-sm font-bold text-slate-800">Kontrol Libur Sesi</p>
              <p className="text-[11px] text-slate-500">Atur libur sekali per sesi-hari, lalu semua santri otomatis ikut `L`.</p>
            </div>
            <div className="overflow-x-auto">
              <div className="min-w-[640px] space-y-2">
                {SESSIONS.map(session => {
                  const sessionDays = days.filter(day => !isHoliday(day.label, session))
                  return (
                    <div key={session} className="grid grid-cols-[96px_repeat(7,minmax(0,1fr))] gap-2 items-center">
                      <div className="text-xs font-black uppercase tracking-wide text-slate-600">{session}</div>
                      {sessionDays.map(day => {
                        const active = isColumnLibur(day.dateStr, session)
                        return (
                          <button
                            key={`${session}-${day.dateStr}`}
                            type="button"
                            onClick={() => toggleColumnLibur(day.dateStr, session)}
                            className={`rounded-xl border px-2 py-2 text-center transition-colors ${
                              active
                                ? 'border-slate-300 bg-slate-100 text-slate-700'
                                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            <div className="text-[10px] font-black uppercase">{day.label.slice(0, 3)}</div>
                            <div className="text-[10px]">{day.shortDate}</div>
                            <div className="mt-1 text-[11px] font-bold">{active ? 'L' : 'Aktif'}</div>
                          </button>
                        )
                      })}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        {inputMode === 'mobile' ? (
        <MobileAbsensiCards
          santriList={filteredMobileSantri}
          days={days}
          gridData={gridData}
          isHoliday={isHoliday}
          isColumnLibur={isColumnLibur}
          onCycleCell={cycleCellValue}
          onFillRow={handleFillRow}
        />
      ) : (
        <div className="bg-white border rounded-xl shadow-sm overflow-hidden flex flex-col h-[75vh]">
          <div className="overflow-y-auto overflow-x-hidden hover:overflow-x-auto flex-1">
            <table className="w-full text-sm border-collapse">
              <thead className="bg-slate-100 sticky top-0 z-40 shadow-sm outline outline-1 outline-slate-200">
              <tr>
                <th className="p-3 text-left border w-48 bg-slate-100">Nama Santri</th>
                <th className="p-2 text-center border w-32 bg-slate-100">Aksi Cepat</th>
                {days.map(day => {
                  const activeCount = SESSIONS.filter(s => !isHoliday(day.label, s)).length;
                  if (activeCount === 0) return null;
                  return (
                    <th key={day.dateStr} colSpan={activeCount} className="border text-center py-2 px-1">
                      <div className="font-bold text-slate-800">{day.label}</div>
                      <div className="text-xs text-slate-500 font-normal">{day.shortDate}</div>
                    </th>
                  );
                })}
              </tr>
              <tr>
                <th className="border"></th>
                <th className="border"></th>
                {days.map(day => {
                  const activeCount = SESSIONS.filter(s => !isHoliday(day.label, s)).length;
                  if (activeCount === 0) return null;
                  return (
                    <React.Fragment key={day.dateStr + 'header'}>
                      {!isHoliday(day.label, 'shubuh') && <th className="border text-center text-xs text-slate-500 w-10 bg-slate-50">S</th>}
                      {!isHoliday(day.label, 'ashar') && <th className="border text-center text-xs text-slate-500 w-10 bg-slate-50">A</th>}
                      {!isHoliday(day.label, 'maghrib') && <th className="border text-center text-xs text-slate-500 w-10 bg-slate-50">M</th>}
                    </React.Fragment>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {dataSantri.map((s, rowIdx) => {
                let currentCellIndex = 0; 
                return (
                  <tr key={s.id} className={rowIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                    <td className="p-2 border font-medium truncate">
                      {s.nama_lengkap}
                    </td>
                    
                    <td className="p-1 border text-center">
                        <div className="flex justify-center gap-1">
                          <button 
                            onClick={() => handleFillRow(s.id, 'A')}
                            className="w-6 h-6 rounded bg-red-100 text-red-700 hover:bg-red-200 text-xs font-bold border border-red-200"
                            title="Set Alfa Seminggu"
                          >
                            A
                          </button>
                          <button 
                            onClick={() => handleFillRow(s.id, 'S')}
                            className="w-6 h-6 rounded bg-yellow-100 text-yellow-700 hover:bg-yellow-200 text-xs font-bold border border-yellow-200"
                            title="Set Sakit Seminggu"
                          >
                            S
                          </button>
                          <button 
                            onClick={() => handleFillRow(s.id, 'I')}
                            className="w-6 h-6 rounded bg-blue-100 text-blue-700 hover:bg-blue-200 text-xs font-bold border border-blue-200"
                            title="Set Izin Seminggu"
                          >
                            I
                          </button>
                          <button 
                            onClick={() => handleFillRow(s.id, 'H')}
                            className="w-6 h-6 rounded bg-slate-100 text-slate-500 hover:bg-slate-200 flex items-center justify-center border border-slate-200"
                            title="Reset / Hapus Baris"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                      {days.map(day => {
                        const val = gridData[s.id]?.[day.dateStr] || { shubuh: 'H', ashar: 'H', maghrib: 'H' }
                        return (
                          <React.Fragment key={day.dateStr + s.id}>
                            {SESSIONS.map(session => {
                              const isOff = isHoliday(day.label, session)
                              const columnLibur = isColumnLibur(day.dateStr, session)
                              if (isOff) return null;

                              const cellId = `cell-${rowIdx}-${currentCellIndex}`
                              const cellColIndex = currentCellIndex 
                              currentCellIndex++ 

                              return (
                                <CellInput 
                                  key={session as string}
                                  id={cellId}
                                  value={columnLibur ? 'L' : ((val[session] as string) ?? 'H')} 
                                  isHoliday={isOff}
                                  readOnly={columnLibur}
                                  onChange={(v) => handleCellChange(s.id, day.dateStr, session, v)} 
                                  onKeyDown={(e) => handleKeyDown(e, rowIdx, cellColIndex)}
                                />
                              )
                            })}
                          </React.Fragment>
                        )
                      })}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {hasLoaded && inputMode === 'mobile' && dataSantri.length > 0 && autosave.status !== 'idle' && (
        <div className="no-print pointer-events-none fixed inset-x-0 bottom-[calc(var(--bn)+0.75rem)] z-30 flex justify-center">
          <div className="pointer-events-auto shadow-lg rounded-full bg-white">
            <AutosaveIndicator status={autosave.status} pendingCount={autosave.pendingCount} onRetry={() => void autosave.flush()} />
          </div>
        </div>
      )}

      {/* MODAL EXPORT GLOBAL ALFA */}
      {showExportModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200">
            <div className="p-6">
              <div className="flex justify-between items-center mb-6">
                <h3 className="text-xl font-bold text-slate-800">Export Rekap Alfa</h3>
                <button onClick={() => setShowExportModal(false)} className="p-1 rounded-full hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors">
                  <X className="w-6 h-6" />
                </button>
              </div>
              
              <p className="text-sm text-slate-500 mb-6 leading-relaxed">
                Akan mengekspor <strong>seluruh santri</strong> di semua kelas yang memiliki catatan <strong>Alfa (A)</strong> di pekan terpilih.
              </p>
              
              <div className="space-y-4">
                <label className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Urutkan Berdasarkan:</label>
                <div className="grid grid-cols-2 gap-3">
                  <button 
                    onClick={() => setExportSortBy('asrama')}
                    className={`p-4 rounded-xl border-2 text-left transition-all group ${exportSortBy === 'asrama' ? 'border-green-600 bg-green-50' : 'border-slate-100 hover:border-slate-200'}`}
                  >
                    <div className={`font-bold transition-colors ${exportSortBy === 'asrama' ? 'text-green-700' : 'text-slate-700'}`}>Asrama</div>
                    <div className="text-[10px] text-slate-500 mt-1">Asrama → Kamar → Nama</div>
                  </button>
                  <button 
                    onClick={() => setExportSortBy('kelas')}
                    className={`p-4 rounded-xl border-2 text-left transition-all group ${exportSortBy === 'kelas' ? 'border-green-600 bg-green-50' : 'border-slate-100 hover:border-slate-200'}`}
                  >
                    <div className={`font-bold transition-colors ${exportSortBy === 'kelas' ? 'text-green-700' : 'text-slate-700'}`}>Kelas</div>
                    <div className="text-[10px] text-slate-500 mt-1">Kelas → Nama</div>
                  </button>
                </div>
              </div>
              
              <button 
                onClick={() => {
                  setShowExportModal(false)
                  setTimeout(handleExportGlobalA, 100)
                }}
                className="w-full mt-8 bg-slate-900 text-white py-3.5 rounded-xl font-bold hover:bg-slate-800 shadow-xl transition-all active:scale-[0.98]"
              >
                Download Excel (Rekap Global)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function MobileAbsensiCards({
  santriList,
  days,
  gridData,
  isHoliday,
  isColumnLibur,
  onCycleCell,
  onFillRow,
}: {
  santriList: any[]
  days: { dateStr: string; label: string; shortDate: string }[]
  gridData: Record<string, any>
  isHoliday: (dayName: string, session: SessionType) => boolean
  isColumnLibur: (dateStr: string, session: SessionType) => boolean
  onCycleCell: (santriId: string, dateStr: string, session: SessionType) => void
  onFillRow: (santriId: string, value: string) => void
}) {
  if (santriList.length === 0) {
    return (
      <div className="text-center py-14 bg-white rounded-2xl border border-dashed border-slate-200">
        <Search className="w-10 h-10 text-slate-200 mx-auto mb-3" />
        <p className="text-sm font-semibold text-slate-500">Santri tidak ditemukan</p>
      </div>
    )
  }

  return (
    <div className="space-y-3 pb-24">
      {santriList.map(s => {
        const santriGrid = gridData[s.id] || {}
        return (
          <div key={s.id} className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <div className="p-3 border-b border-slate-100">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-black text-slate-900 text-sm leading-tight truncate">{s.nama_lengkap}</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    {s.nis} · {s.asrama || '-'} / {s.kamar || '-'} · {s.kelas_pesantren || '-'}
                  </p>
                </div>
                <div className="grid grid-cols-4 gap-1 shrink-0">
                  {(['H', 'A', 'I', 'S'] as const).map(status => (
                    <button
                      key={status}
                      onClick={() => onFillRow(s.id, status)}
                      className={`w-7 h-7 rounded-lg text-[11px] font-black border ${statusButtonClass(status)}`}
                      title={`Set ${status} seminggu`}
                    >
                      {status === 'H' ? <Trash2 className="w-3.5 h-3.5 mx-auto" /> : status}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="p-2">
              <div className="grid grid-cols-[2.4rem_repeat(7,minmax(0,1fr))] gap-1 mb-1">
                <div />
                {days.map(day => (
                  <div key={day.dateStr} className="text-center">
                    <div className="text-[9px] font-black text-slate-500 uppercase leading-tight">{day.label.slice(0, 3)}</div>
                    <div className="text-[9px] text-slate-400 leading-tight">{day.shortDate}</div>
                  </div>
                ))}
              </div>

              {SESSIONS.map(session => (
                <div key={session} className="grid grid-cols-[2.4rem_repeat(7,minmax(0,1fr))] gap-1 mb-1 last:mb-0">
                  <div className="h-8 flex items-center justify-center text-[10px] font-black text-slate-500 bg-slate-50 rounded-lg border border-slate-100">
                    {SESSION_LABEL[session]}
                  </div>
                  {days.map(day => {
                    const off = isHoliday(day.label, session)
                    const columnLibur = isColumnLibur(day.dateStr, session)
                    const value = columnLibur ? 'L' : (santriGrid[day.dateStr]?.[session] || 'H')
                    return (
                      <button
                        key={`${day.dateStr}-${session}`}
                        disabled={off || columnLibur}
                        onClick={() => onCycleCell(s.id, day.dateStr, session)}
                        className={`h-8 rounded-lg text-xs font-black border transition-colors active:scale-95 ${
                          off ? 'bg-slate-100 text-slate-300 border-slate-100 cursor-not-allowed' : statusButtonClass(value)
                        }`}
                      >
                        {off ? '-' : value}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

function statusButtonClass(value: string) {
  if (value === 'A') return 'bg-red-100 text-red-800 border-red-200'
  if (value === 'I') return 'bg-blue-100 text-blue-800 border-blue-200'
  if (value === 'S') return 'bg-yellow-100 text-yellow-800 border-yellow-200'
  if (value === 'L') return 'bg-slate-100 text-slate-500 border-slate-200'
  return 'bg-slate-50 text-slate-500 border-slate-200'
}

function CellInput({ 
  id,
  value, 
  isHoliday,
  readOnly,
  onChange,
  onKeyDown
}: { 
  key?: React.Key,
  id: string,
  value: string, 
  isHoliday: boolean,
  readOnly?: boolean,
  onChange: (v: string) => void,
  onKeyDown: (e: React.KeyboardEvent) => void
}) {
  let bgColor = ''
  if (isHoliday) bgColor = 'bg-slate-200 text-slate-400 cursor-not-allowed'
  else if (value === 'L') bgColor = 'bg-slate-100 text-slate-500 font-bold cursor-not-allowed'
  else if (value === 'S') bgColor = 'bg-yellow-100 text-yellow-800'
  else if (value === 'I') bgColor = 'bg-blue-100 text-blue-800'
  else if (value === 'A') bgColor = 'bg-red-100 text-red-800 font-bold'

  return (
    <td className={`border p-0 h-8 ${isHoliday ? 'bg-slate-200' : ''}`}>
      <input 
        id={id}
        type="text" 
        maxLength={1}
        disabled={isHoliday}
        readOnly={readOnly}
        className={`w-full h-full text-center focus:outline-none focus:bg-green-100 focus:ring-2 focus:ring-inset focus:ring-green-500 uppercase cursor-pointer transition-colors ${bgColor}`}
        value={isHoliday ? '-' : (value === 'H' ? '' : value)}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={(e) => e.target.select()}
        autoComplete="off"
      />
    </td>
  )
}
