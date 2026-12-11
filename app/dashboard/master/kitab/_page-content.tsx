'use client'

import React from 'react'

import { useState, useEffect } from 'react'
import { getMarhalahList, getMapelList, getKitabList, tambahKitab, hapusKitab, importKitabMassal, getTahunAjaranAktif, getTahunAjaranList, copyKitabFromTahunAjaran, editKitab } from './actions'
import { Book, Plus, Trash2, FileSpreadsheet, Download, Upload, CheckCircle, Loader2, List, CalendarDays, AlertTriangle, Copy, X, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import Pagination, { usePagination } from '@/components/ui/pagination'
import Link from 'next/link'
import { useConfirm } from '@/components/ui/confirm-dialog'
import { DashboardPageHeader } from '@/components/dashboard/page-header'

export default function MasterKitabPage() {
  const confirm = useConfirm()
  const [tab, setTab] = useState<'LIST' | 'IMPORT'>('LIST')
  
  // Data
  const [marhalahList, setMarhalahList] = useState<any[]>([])
  const [mapelList, setMapelList] = useState<any[]>([])
  const [kitabList, setKitabList] = useState<any[]>([])
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [tahunAktif, setTahunAktif] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  // Filter List
  const [filterMarhalah, setFilterMarhalah] = useState('')

  // State Import
  const [excelData, setExcelData] = useState<any[]>([])
  const [isProcessing, setIsProcessing] = useState(false)

  // State Copy
  const [tahunAjaranList, setTahunAjaranList] = useState<any[]>([])
  const [copyModalOpen, setCopyModalOpen] = useState(false)
  const [copySourceId, setCopySourceId] = useState<number | ''>('')
  const [isCopying, setIsCopying] = useState(false)

  // State Edit
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [editingKitab, setEditingKitab] = useState<any>(null)
  const [isEditing, setIsEditing] = useState(false)

  useEffect(() => {
    initData()
  }, [])

  useEffect(() => {
    loadKitab()
  }, [filterMarhalah])

  const initData = async () => {
    const [m, mp, ta, tal] = await Promise.all([getMarhalahList(), getMapelList(), getTahunAjaranAktif(), getTahunAjaranList()])
    setMarhalahList(m)
    setMapelList(mp)
    setTahunAktif(ta)
    setTahunAjaranList(tal)
  }

  const handleCopyKitab = async () => {
    if (copySourceId === '') return toast.error('Pilih tahun ajaran sumber terlebih dahulu')
    setIsCopying(true)
    const res = await copyKitabFromTahunAjaran(copySourceId as number)
    setIsCopying(false)
    if ('error' in res) return toast.error(res.error)
    toast.success(`${res.count} kitab disalin${res.skipped > 0 ? `, ${res.skipped} dilewati (sudah ada)` : ''}`)
    setCopyModalOpen(false)
    setCopySourceId('')
    loadKitab()
  }

  const loadKitab = async () => {
    setLoading(true)
    const res = await getKitabList(filterMarhalah)
    setKitabList(res)
    setLoading(false)
  }

  // --- HANDLER MANUAL ---
  const handleTambah = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const toastId = toast.loading("Menambahkan...")
    
    const res = await tambahKitab(formData)
    toast.dismiss(toastId)

    if ('error' in res) {
        toast.error(res.error)
    } else {
        toast.success("Kitab ditambahkan")
        loadKitab()
        e.currentTarget.reset()
    }
  }

  const handleHapus = async (id: string) => {
    if(!await confirm("Hapus kitab ini?")) return
    const toastId = toast.loading("Menghapus...")
    const res = await hapusKitab(id)
    toast.dismiss(toastId)
    
    if (res && 'error' in res) {
        toast.error(res.error)
    } else {
        toast.success("Kitab berhasil dihapus")
        loadKitab()
    }
  }

  const handleEditSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!editingKitab) return
    const formData = new FormData(e.currentTarget)
    setIsEditing(true)
    const res = await editKitab(editingKitab.id, formData)
    setIsEditing(false)
    if ('error' in res) {
        toast.error(res.error)
    } else {
        toast.success("Kitab berhasil diperbarui")
        setEditModalOpen(false)
        setEditingKitab(null)
        loadKitab()
    }
  }

  // --- HANDLER EXCEL ---
  const downloadTemplate = async () => {
    const XLSX = await import('xlsx')
    const rows = [
       { "NAMA KITAB": "Jurumiyah", "MARHALAH": "Ibtidaiyyah 1", "LABEL RAPOR": "Nahwu" },
       { "NAMA KITAB": "Kailani", "MARHALAH": "Ibtidaiyyah 1", "LABEL RAPOR": "Sharaf" }
    ]
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, "Master Kitab")
    XLSX.writeFile(wb, "Template_Kitab.xlsx")
  }

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const XLSX = await import('xlsx')
      const arrayBuffer = await file.arrayBuffer()
      const wb = XLSX.read(arrayBuffer, { type: 'array' })
      const data = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]])
      // Bersihkan data
      setExcelData(JSON.parse(JSON.stringify(data)))
      toast.success(`${data.length} baris terbaca`)
    } catch {
      toast.error("Gagal membaca file Excel")
    }
  }

  const handleSimpanImport = async () => {
    if(excelData.length === 0) return
    setIsProcessing(true)
    const res = await importKitabMassal(excelData)
    setIsProcessing(false)
    
    if ((res as any).success) {
        const { inserted, updated, failed } = res as any
        const parts = []
        if (inserted > 0) parts.push(`${inserted} ditambahkan`)
        if (updated > 0) parts.push(`${updated} diperbarui`)
        if (failed > 0) parts.push(`${failed} dilewati`)
        toast.success(`Import selesai: ${parts.join(', ')}`)
        setExcelData([])
        setTab('LIST')
        loadKitab()
    } else {
        toast.error((res as any).error)
    }
  }

  const { paged: pagedKitabList, totalPages: totalPagesKitabList, safePage: safePageKitabList } = usePagination(kitabList, pageSize, page)

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-20">
      
      {/* HEADER */}
      <div className="flex flex-col gap-4 border-b pb-4 md:flex-row md:items-start md:justify-between">
        <DashboardPageHeader
          title="Manajemen Kitab"
          description="Database kitab kuning per marhalah. Harga UPK dikelola di Katalog UPK."
          className="flex-1"
        />
        
        <div className="flex flex-wrap gap-2 items-start">
          <button
            onClick={() => setCopyModalOpen(true)}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-700 shadow-sm hover:bg-slate-50"
          >
            <Copy className="h-4 w-4" />
            Copy dari Tahun Lalu
          </button>
          <div className="flex bg-slate-100 p-1 rounded-lg">
             <button onClick={() => setTab('LIST')} className={`px-4 py-2 rounded-md text-sm font-bold flex items-center gap-2 transition-all ${tab === 'LIST' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
               <List className="w-4 h-4"/> Daftar Kitab
             </button>
             <button onClick={() => setTab('IMPORT')} className={`px-4 py-2 rounded-md text-sm font-bold flex items-center gap-2 transition-all ${tab === 'IMPORT' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
               <FileSpreadsheet className="w-4 h-4"/> Import Excel
             </button>
          </div>
        </div>
      </div>

      {/* BANNER TAHUN AJARAN */}
      {tahunAktif ? (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl px-5 py-3 flex items-center gap-3">
          <CalendarDays className="w-5 h-5 text-emerald-600 flex-shrink-0" />
          <p className="text-sm text-emerald-800">
            Menampilkan kitab tahun ajaran: <span className="font-bold">{tahunAktif.nama}</span>
            <span className="text-emerald-600"> — Kitab baru otomatis masuk ke tahun ini.</span>
          </p>
        </div>
      ) : (
        <div className="bg-amber-50 border border-amber-300 rounded-xl px-5 py-4 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-bold text-amber-800">Belum ada tahun ajaran aktif!</p>
            <p className="text-xs text-amber-700 mt-0.5">Kitab tidak bisa ditambahkan sebelum tahun ajaran diaktifkan.</p>
            <Link href="/dashboard/pengaturan/tahun-ajaran" className="inline-flex items-center gap-1.5 mt-2 text-xs font-bold text-amber-800 underline hover:text-amber-900">
              <CalendarDays className="w-3.5 h-3.5" /> Atur Tahun Ajaran →
            </Link>
          </div>
        </div>
      )}

      {/* --- TAB LIST & INPUT MANUAL --- */}
      {tab === 'LIST' && (
         <div className="grid grid-cols-1 md:grid-cols-3 gap-6 animate-in fade-in slide-in-from-left-2">
            
            {/* FORM INPUT */}
            <div className="md:col-span-1">
                <div className="bg-white p-5 rounded-xl border shadow-sm sticky top-4">
                    <h3 className="font-bold text-slate-700 mb-4 flex items-center gap-2"><Plus className="w-4 h-4"/> Tambah Kitab</h3>
                    <form onSubmit={handleTambah} className="space-y-3">
                        <div>
                            <label className="text-xs font-bold text-slate-500 uppercase">Nama Kitab</label>
                            <input name="nama_kitab" required className="w-full p-2 border border-slate-200 rounded-xl text-sm" placeholder="Contoh: Jurumiyah"/>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-slate-500 uppercase">Tingkat (Marhalah)</label>
                            <select name="marhalah_id" required className="w-full p-2 border border-slate-200 rounded-xl text-sm bg-white">
                                <option value="">-- Pilih --</option>
                                {marhalahList.map(m => <option key={m.id} value={m.id}>{m.nama}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-slate-500 uppercase">Label Rapor (Opsional)</label>
                            <select name="mapel_id" className="w-full p-2 border border-slate-200 rounded-xl text-sm bg-white">
                                <option value="">-- Tanpa Label Rapor --</option>
                                {mapelList.map(m => <option key={m.id} value={m.id}>{m.nama}</option>)}
                            </select>
                            <p className="text-[11px] text-slate-400 mt-1">Hanya dipakai sebagai label kolom Mata Pelajaran saat cetak rapor.</p>
                        </div>
                        <button className="w-full bg-emerald-600 text-white py-2 rounded-lg font-bold shadow hover:bg-emerald-700">Simpan</button>
                    </form>
                </div>
            </div>

            {/* TABEL LIST */}
            <div className="md:col-span-2 space-y-4">
                {/* Filter */}
                <div className="flex items-center gap-2 bg-white p-2 rounded-lg border shadow-sm">
                    <span className="text-xs font-bold text-slate-500 ml-2">Filter:</span>
                    <select 
                        value={filterMarhalah} 
                        onChange={(e) => setFilterMarhalah(e.target.value)}
                        className="flex-1 bg-transparent text-sm font-bold text-slate-700 outline-none"
                    >
                        <option value="">Semua Marhalah</option>
                        {marhalahList.map(m => <option key={m.id} value={m.id}>{m.nama}</option>)}
                    </select>
                </div>

                <div className="bg-white border rounded-xl shadow-sm overflow-hidden">
                    <>
<table className="w-full text-sm text-left">
                        <thead className="bg-slate-50 text-slate-600 font-bold border-b">
                            <tr>
                                <th className="px-4 py-3">Nama Kitab</th>
                                <th className="px-4 py-3 text-center">Aksi</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {loading ? (
                                <tr><td colSpan={2} className="text-center py-10"><Loader2 className="w-6 h-6 animate-spin mx-auto text-slate-400"/></td></tr>
                            ) : kitabList.length === 0 ? (
                                <tr><td colSpan={2} className="text-center py-10 text-slate-400">Belum ada data.</td></tr>
                            ) : (
                                pagedKitabList.map(k => (
                                    <tr key={k.id} className="hover:bg-slate-50">
                                        <td className="px-4 py-3">
                                            <p className="font-bold text-slate-800">{k.nama_kitab}</p>
                                            <p className="text-xs text-slate-500">
                                              {k.marhalah_nama}
                                              {k.mapel_nama ? <> • <span className="text-slate-400">Label Rapor: {k.mapel_nama}</span></> : null}
                                            </p>
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            <div className="flex justify-center gap-1">
                                                <button onClick={() => { setEditingKitab(k); setEditModalOpen(true) }} className="p-1.5 text-blue-500 hover:bg-blue-50 rounded"><Pencil className="w-4 h-4"/></button>
                                                <button onClick={() => handleHapus(k.id)} className="p-1.5 text-red-500 hover:bg-red-50 rounded"><Trash2 className="w-4 h-4"/></button>
                                            </div>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
              <Pagination
                currentPage={safePageKitabList}
                totalPages={totalPagesKitabList}
                pageSize={pageSize}
                total={kitabList.length}
                onPageChange={setPage}
                onPageSizeChange={(s) => { setPageSize(s); setPage(1) }}
              />
                    </>
                </div>
            </div>

         </div>
      )}

      {/* --- TAB 2: IMPORT EXCEL --- */}
      {tab === 'IMPORT' && (
         <div className="space-y-6 animate-in fade-in slide-in-from-right-2">
             <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-blue-50 p-6 rounded-xl border border-blue-100 flex flex-col items-center text-center space-y-3">
                   <Download className="w-8 h-8 text-blue-600"/>
                   <h3 className="font-bold text-blue-900">1. Template Data Kitab</h3>
                   <button onClick={downloadTemplate} className="bg-white text-blue-700 px-4 py-2 rounded shadow-sm font-bold text-xs border hover:bg-blue-50">Download .xlsx</button>
                </div>
                <div className="bg-green-50 p-6 rounded-xl border border-green-100 flex flex-col items-center text-center space-y-3">
                   <Upload className="w-8 h-8 text-green-600"/>
                   <h3 className="font-bold text-green-900">2. Upload Excel</h3>
                   <div className="relative">
                      <input type="file" accept=".xlsx" onChange={handleUpload} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"/>
                      <button className="bg-green-600 text-white px-4 py-2 rounded shadow-sm font-bold text-xs hover:bg-green-700">Pilih File</button>
                   </div>
                </div>
             </div>

             {excelData.length > 0 && (
                <div className="bg-white border rounded-xl p-4">
                    <div className="flex justify-between items-center mb-4">
                        <h3 className="font-bold text-slate-700 flex items-center gap-2"><CheckCircle className="w-4 h-4 text-green-500"/> Preview ({excelData.length})</h3>
                        <button onClick={handleSimpanImport} disabled={isProcessing} className="bg-green-700 text-white px-6 py-2 rounded-lg font-bold text-sm shadow hover:bg-green-800 disabled:opacity-50">
                            {isProcessing ? "Menyimpan..." : "Simpan Semua"}
                        </button>
                    </div>
                    <div className="max-h-64 overflow-auto border rounded">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-slate-100 sticky top-0">
                                <tr><th className="p-2">Kitab</th><th className="p-2">Marhalah</th><th className="p-2">Label Rapor</th></tr>
                            </thead>
                            <tbody>
                                {excelData.map((d,i)=>(
                                    <tr key={i} className="border-b">
                                        <td className="p-2">{d['NAMA KITAB']||d['nama kitab']}</td>
                                        <td className="p-2">{d['MARHALAH']||d['marhalah']}</td>
                                        <td className="p-2">{d['LABEL RAPOR']||d['label rapor']||d['MAPEL']||d['mapel']||'-'}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
             )}
         </div>
      )}

      {copyModalOpen && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
            <div className="p-5 border-b flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-800">Copy Kitab dari Tahun Lalu</h3>
                <p className="text-xs text-slate-500 mt-0.5">Kitab yang namanya sudah ada di tahun ini akan dilewati.</p>
              </div>
              <button onClick={() => setCopyModalOpen(false)} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5"/></button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="text-xs font-bold text-slate-500">Pilih Tahun Ajaran Sumber</label>
                <select
                  value={copySourceId}
                  onChange={e => setCopySourceId(e.target.value ? parseInt(e.target.value) : '')}
                  className="w-full border rounded-lg px-3 py-2 text-sm mt-1 outline-none focus:border-emerald-500"
                >
                  <option value="">-- Pilih Tahun Ajaran --</option>
                  {tahunAjaranList.filter((t: any) => t.id !== tahunAktif?.id).map((t: any) => (
                    <option key={t.id} value={t.id}>{t.nama}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="p-5 border-t flex justify-end gap-2">
              <button onClick={() => setCopyModalOpen(false)} className="px-4 py-2 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-100">Batal</button>
              <button onClick={handleCopyKitab} disabled={isCopying} className="px-4 py-2 rounded-lg text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 flex items-center gap-2">
                {isCopying ? <Loader2 className="w-4 h-4 animate-spin"/> : <Copy className="w-4 h-4"/>} Copy Sekarang
              </button>
            </div>
          </div>
        </div>
      )}

      {editModalOpen && editingKitab && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-xl w-full max-w-md">
            <div className="p-5 border-b flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-800">Edit Kitab</h3>
                <p className="text-xs text-slate-500 mt-0.5">Ubah informasi kitab.</p>
              </div>
              <button onClick={() => { setEditModalOpen(false); setEditingKitab(null) }} className="text-slate-400 hover:text-slate-600"><X className="w-5 h-5"/></button>
            </div>
            <form onSubmit={handleEditSubmit}>
              <div className="p-5 space-y-4">
                <div>
                  <label className="text-xs font-bold text-slate-500 uppercase">Nama Kitab</label>
                  <input name="nama_kitab" defaultValue={editingKitab.nama_kitab} required className="w-full p-2 border border-slate-200 rounded-xl text-sm" placeholder="Contoh: Jurumiyah"/>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 uppercase">Tingkat (Marhalah)</label>
                  <select name="marhalah_id" defaultValue={editingKitab.marhalah_id} required className="w-full p-2 border border-slate-200 rounded-xl text-sm bg-white">
                    <option value="">-- Pilih --</option>
                    {marhalahList.map(m => <option key={m.id} value={m.id}>{m.nama}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-500 uppercase">Label Rapor (Opsional)</label>
                  <select name="mapel_id" defaultValue={editingKitab.mapel_id ?? ''} className="w-full p-2 border border-slate-200 rounded-xl text-sm bg-white">
                    <option value="">-- Tanpa Label Rapor --</option>
                    {mapelList.map(m => <option key={m.id} value={m.id}>{m.nama}</option>)}
                  </select>
                  <p className="text-[11px] text-slate-400 mt-1">Hanya dipakai sebagai label kolom Mata Pelajaran saat cetak rapor.</p>
                </div>
              </div>
              <div className="p-5 border-t flex justify-end gap-2">
                <button type="button" onClick={() => { setEditModalOpen(false); setEditingKitab(null) }} className="px-4 py-2 rounded-lg text-sm font-bold text-slate-600 hover:bg-slate-100">Batal</button>
                <button type="submit" disabled={isEditing} className="px-4 py-2 rounded-lg text-sm font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 flex items-center gap-2">
                  {isEditing ? <Loader2 className="w-4 h-4 animate-spin"/> : <Pencil className="w-4 h-4"/>} Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  )
}
