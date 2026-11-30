'use client'

import { useState, useEffect } from 'react'
import { useAutosave, AutosaveIndicator } from '@/lib/hooks/use-autosave'
import { getSessionInfo, getKamarsMalam, getDataAbsenMalamKamar, batchSaveAbsenMalam, tandaiSantriKembaliDariAbsenMalam } from './actions'
import { Moon, Home, ChevronLeft, ChevronRight, Loader2, Lock, LogIn, MessageSquareText } from 'lucide-react'
import { toast } from 'sonner'
import { SantriPhotoAvatar } from '@/components/ui/santri-photo-avatar'
import { ROOM_REQUIRED_ASRAMA_LIST, isAsramaTanpaKamar } from '@/lib/asrama'

const ASRAMA_LIST = ROOM_REQUIRED_ASRAMA_LIST

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

type MalamPending = { santri_id: string; status: string; keterangan: string; tanggal: string }

export default function AbsenMalamPage() {
  const [asrama, setAsrama] = useState<string>(ASRAMA_LIST[0] || '')
  const [asramaBinaan, setAsramaBinaan] = useState<string | null>(null)
  const [tanggal, setTanggal] = useState(todayStr())

  // Daftar kamar (ringan)
  const [kamars, setKamars] = useState<string[]>([])
  const [loadingKamars, setLoadingKamars] = useState(false)
  const [kamarIdx, setKamarIdx] = useState(0)

  // Data santri kamar aktif (lazy, dengan cache)
  const [santriKamar, setSantriKamar] = useState<any[]>([])
  const [loadingKamar, setLoadingKamar] = useState(false)
  const [kamarCache, setKamarCache] = useState<Record<string, any[]>>({})

  const [localStatus, setLocalStatus] = useState<Record<string, string>>({})
  const [localKeterangan, setLocalKeterangan] = useState<Record<string, string>>({})
  const [returningId, setReturningId] = useState<string | null>(null)

  // Simpan otomatis (debounce + batch) — tidak ada tombol Simpan.
  const autosave = useAutosave<MalamPending>({
    save: async (items) => {
      const byTanggal = new Map<string, MalamPending[]>()
      for (const it of items) byTanggal.set(it.tanggal, [...(byTanggal.get(it.tanggal) || []), it])
      for (const [tgl, list] of byTanggal) {
        const res = await batchSaveAbsenMalam(
          list.map(({ santri_id, status, keterangan }) => ({ santri_id, status, keterangan })),
          tgl
        )
        if ('error' in res) {
          // Error dari server tidak akan berhasil bila diulang; tampilkan dan lanjut.
          toast.error(res.error)
        }
      }
      return true
    },
  })

  useEffect(() => {
    getSessionInfo().then(s => {
      if (s?.asrama_binaan) { setAsramaBinaan(s.asrama_binaan); setAsrama(s.asrama_binaan) }
    })
  }, [])

  // Load daftar kamar saat asrama/tanggal berubah
  useEffect(() => {
    if (!asrama) return
    setLoadingKamars(true)
    setKamars([])
    setSantriKamar([])
    setKamarCache({})
    setKamarIdx(0)
    getKamarsMalam(asrama).then(res => {
      setKamars(res)
      setLoadingKamars(false)
    })
  }, [asrama, tanggal])

  // Load santri kamar aktif — lazy, dengan cache per kamar+tanggal
  useEffect(() => {
    if (!kamars.length) return
    const kamar = kamars[kamarIdx]
    if (!kamar) return

    const cacheKey = `${kamar}__${tanggal}`
    if (kamarCache[cacheKey]) {
      const cached = kamarCache[cacheKey]
      setSantriKamar(cached)
      // Restore localStatus dari cache
      const map: Record<string, string> = {}
      const ketMap: Record<string, string> = {}
      cached.forEach((s: any) => { map[s.id] = s.status })
      cached.forEach((s: any) => { ketMap[s.id] = s.keterangan || '' })
      setLocalStatus(prev => ({ ...prev, ...map }))
      setLocalKeterangan(prev => ({ ...prev, ...ketMap }))
      return
    }

    setLoadingKamar(true)
    setSantriKamar([])
    // Pastikan perubahan terakhir sudah tersimpan sebelum data kamar dibaca dari server.
    autosave.flush().then(() => getDataAbsenMalamKamar(asrama, kamar, tanggal)).then(res => {
      setSantriKamar(res)
      setKamarCache(prev => ({ ...prev, [`${kamar}__${tanggal}`]: res }))
      const map: Record<string, string> = {}
      const ketMap: Record<string, string> = {}
      res.forEach((s: any) => { map[s.id] = s.status })
      res.forEach((s: any) => { ketMap[s.id] = s.keterangan || '' })
      setLocalStatus(prev => ({ ...prev, ...map }))
      setLocalKeterangan(prev => ({ ...prev, ...ketMap }))
      setLoadingKamar(false)
    })
  }, [kamarIdx, kamars, tanggal])

  const activeKamar = kamars[kamarIdx] ?? ''
  const roomFeatureBlocked = isAsramaTanpaKamar(asramaBinaan ?? asrama)

  const hadir = santriKamar.filter(s => (localStatus[s.id] ?? 'HADIR') === 'HADIR').length
  const alfa  = santriKamar.filter(s => (localStatus[s.id] ?? 'HADIR') === 'ALFA').length
  const izin  = santriKamar.filter(s => (localStatus[s.id] ?? 'HADIR') === 'IZIN').length

  const queueSave = (id: string, status: string, keterangan: string) => {
    const santri = santriKamar.find(s => s.id === id)
    // Izin otomatis yang di-override ALFA wajib beralasan (aturan server) — tunda sampai alasan terisi.
    if (santri?.is_izin && status === 'ALFA' && !keterangan.trim()) return
    autosave.mark(`${id}|${tanggal}`, { santri_id: id, status, keterangan, tanggal })
    // Jaga cache kamar tetap sama dengan yang diedit supaya tidak tertimpa saat pindah kamar.
    const cacheKey = `${activeKamar}__${tanggal}`
    setKamarCache(prev => prev[cacheKey]
      ? { ...prev, [cacheKey]: prev[cacheKey].map((s: any) => s.id === id ? { ...s, status, keterangan } : s) }
      : prev)
  }

  const toggle = (id: string) => {
    const next = localStatus[id] === 'ALFA' ? 'HADIR' : 'ALFA'
    const santri = santriKamar.find(s => s.id === id)
    const keterangan = localKeterangan[id] || ''
    setLocalStatus(prev => ({ ...prev, [id]: next }))
    if (santri?.is_izin && next === 'ALFA' && !keterangan.trim()) {
      toast.info('Isi alasan override ALFA agar tersimpan.')
      return
    }
    queueSave(id, next, keterangan)
  }

  const updateKeterangan = (id: string, value: string) => {
    setLocalKeterangan(prev => ({ ...prev, [id]: value }))
    queueSave(id, localStatus[id] || 'HADIR', value)
  }

  const markReturned = async (santriId: string) => {
    const santri = santriKamar.find(s => s.id === santriId)
    if (!santri?.is_izin) return

    setReturningId(santriId)
    const res = await tandaiSantriKembaliDariAbsenMalam(santriId, tanggal)
    setReturningId(null)

    if ('error' in res) {
      toast.error(res.error)
      return
    }

    const updated = santriKamar.map(s => (
      s.id === santriId
        ? { ...s, status: 'HADIR', is_izin: false, izin_id: null, izin_jenis: null, izin_alasan: null, izin_batas: null }
        : s
    ))

    setSantriKamar(updated)
    setLocalStatus(prev => ({ ...prev, [santriId]: 'HADIR' }))
    setKamarCache(prev => ({ ...prev, [`${activeKamar}__${tanggal}`]: updated }))
    toast.success(res.message)
  }

  return (
    <div className="max-w-lg mx-auto pb-32 select-none">

      {/* HEADER */}
      <div className="bg-slate-900 text-white p-5 rounded-b-3xl shadow-xl mb-4 relative overflow-hidden">
        <div className="relative z-10 space-y-3">
          <div className="flex justify-between items-center">
            <h1 className="text-xl font-bold flex items-center gap-2">
              <Moon className="w-5 h-5 text-yellow-300"/> Absen Malam
            </h1>
            <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-sm font-bold ${asramaBinaan ? 'bg-green-800/60 text-green-300' : 'bg-white/10'}`}>
              {asramaBinaan ? <Lock className="w-3 h-3"/> : <Home className="w-3.5 h-3.5 text-slate-400"/>}
              {asramaBinaan
                ? <span>{asramaBinaan}</span>
                : <select value={asrama} onChange={e => setAsrama(e.target.value)}
                    className="bg-transparent text-white text-sm outline-none cursor-pointer">
                    {ASRAMA_LIST.map(a => <option key={a} value={a} className="text-black">{a}</option>)}
                  </select>
              }
            </div>
          </div>

          <input type="date" value={tanggal} onChange={e => setTanggal(e.target.value)}
            className="bg-white/10 text-white text-sm px-3 py-1.5 rounded-xl outline-none border border-white/20 w-full cursor-pointer"/>

          {/* Statistik kamar aktif saja */}
          <div className="flex gap-3">
            <div className="flex-1 bg-white/10 rounded-xl p-3 text-center">
              <p className="text-2xl font-black">{hadir}</p>
              <p className="text-[10px] text-slate-400 font-bold uppercase">Hadir</p>
            </div>
            <div className="flex-1 bg-red-500/20 rounded-xl p-3 text-center">
              <p className="text-2xl font-black text-red-300">{alfa}</p>
              <p className="text-[10px] text-red-400 font-bold uppercase">Alfa</p>
            </div>
            <div className="flex-1 bg-blue-500/20 rounded-xl p-3 text-center">
              <p className="text-2xl font-black text-blue-300">{izin}</p>
              <p className="text-[10px] text-blue-400 font-bold uppercase">Izin</p>
            </div>
          </div>
        </div>
        <div className="absolute -top-10 -right-10 w-40 h-40 bg-yellow-500/10 rounded-full blur-3xl"/>
      </div>

      {/* KAMAR NAV */}
      {loadingKamars ? (
        <div className="flex justify-center py-8"><Loader2 className="w-6 h-6 animate-spin text-slate-400"/></div>
      ) : kamars.length > 0 && (
        <div className="flex items-center gap-2 px-4 mb-3">
          <button onClick={() => setKamarIdx(i => Math.max(0, i - 1))} disabled={kamarIdx === 0}
            className="p-2 bg-white rounded-xl shadow border disabled:opacity-30 active:scale-90">
            <ChevronLeft className="w-5 h-5 text-slate-700"/>
          </button>
          <select value={kamarIdx} onChange={e => setKamarIdx(Number(e.target.value))}
            className="flex-1 bg-white border rounded-xl px-3 py-2 text-sm font-bold text-center outline-none shadow cursor-pointer">
            {kamars.map((k, i) => (
              <option key={k} value={i}>
                Kamar {k} ({/* jumlah tidak diketahui sebelum dibuka */}
                {kamarCache[`${k}__${tanggal}`]?.length ?? '?'} santri)
              </option>
            ))}
          </select>
          <button onClick={() => setKamarIdx(i => Math.min(kamars.length - 1, i + 1))} disabled={kamarIdx === kamars.length - 1}
            className="p-2 bg-white rounded-xl shadow border disabled:opacity-30 active:scale-90">
            <ChevronRight className="w-5 h-5 text-slate-700"/>
          </button>
        </div>
      )}

      {/* CONTENT */}
      {loadingKamar ? (
        <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-slate-400"/></div>
      ) : roomFeatureBlocked ? (
        <div className="mx-4 py-16 text-center bg-white rounded-2xl border border-dashed text-slate-400">
          Asrama ini tidak memakai kamar, jadi tidak ikut fitur absen malam.
        </div>
      ) : kamars.length === 0 && !loadingKamars ? (
        <div className="mx-4 py-16 text-center bg-white rounded-2xl border border-dashed text-slate-400">
          Tidak ada santri di asrama ini.
        </div>
      ) : santriKamar.length === 0 && !loadingKamar && activeKamar ? (
        <div className="mx-4 py-16 text-center bg-white rounded-2xl border border-dashed text-slate-400">
          Pilih kamar untuk memuat data.
        </div>
      ) : santriKamar.length > 0 && (
        <div className="mx-4 bg-white rounded-2xl shadow border overflow-hidden" key={activeKamar}>
          <div className="bg-slate-800 text-white px-4 py-3 flex justify-between items-center">
            <span className="font-black text-base">KAMAR {activeKamar}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-slate-400">{santriKamar.length} santri</span>
            </div>
          </div>

          <div className="divide-y divide-slate-100">
            {santriKamar.map((s: any) => {
              const st = localStatus[s.id] || 'HADIR'
              const keterangan = localKeterangan[s.id] || ''
              const isAlfa = st === 'ALFA'
              const isIzin = s.is_izin && !isAlfa
              const canMarkReturned = s.is_izin && ['PULANG', 'KELUAR_KOMPLEK'].includes(s.izin_jenis)
              return (
                <div key={s.id} role={isIzin ? undefined : 'button'} tabIndex={isIzin ? undefined : 0} onClick={() => !isIzin && toggle(s.id)}
                  className={`w-full grid grid-cols-[auto_1fr_auto] gap-3 px-4 py-3.5 transition-colors active:scale-[0.98] text-left ${
                    isAlfa ? 'bg-red-50' : isIzin ? 'bg-blue-50' : 'hover:bg-slate-50'
                  }`}>
                  <SantriPhotoAvatar
                    src={s.foto_url}
                    name={s.nama_lengkap}
                    alt={`Foto ${s.nama_lengkap}`}
                    size="sm"
                    className="shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-slate-800 whitespace-normal break-words leading-snug">{s.nama_lengkap}</p>
                    <p className="text-[10px] text-slate-400 font-mono">{s.nis}</p>
                    {isIzin && s.izin_alasan ? (
                      <p className="text-[10px] text-blue-500 font-semibold truncate mt-0.5">{s.izin_alasan}</p>
                    ) : null}
                    {!isIzin || isAlfa ? (
                      <div className="mt-2 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 shadow-sm">
                        <MessageSquareText className={`w-4 h-4 shrink-0 ${keterangan ? 'text-amber-500' : 'text-slate-300'}`} />
                        <input
                          value={keterangan}
                          onClick={event => event.stopPropagation()}
                          onKeyDown={event => event.stopPropagation()}
                          onChange={event => updateKeterangan(s.id, event.target.value)}
                          placeholder={s.is_izin ? 'Alasan override ALFA (wajib)' : 'Keterangan opsional'}
                          className="min-w-0 flex-1 bg-transparent text-xs font-medium text-slate-700 outline-none placeholder:text-slate-300"
                        />
                      </div>
                    ) : null}
                  </div>
                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className={`text-xs font-black px-2.5 py-1 rounded-lg ${
                      isAlfa ? 'bg-red-500 text-white' :
                      isIzin ? 'bg-blue-100 text-blue-600' :
                      'bg-green-100 text-green-700'
                    }`}>
                      {isIzin ? 'IZIN' : isAlfa ? 'ALFA' : 'HADIR'}
                    </span>
                    {canMarkReturned ? (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          markReturned(s.id)
                        }}
                        disabled={returningId === s.id}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-black text-white hover:bg-emerald-700 disabled:bg-slate-300"
                      >
                        {returningId === s.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <LogIn className="w-3 h-3" />}
                        Kembali
                      </button>
                    ) : null}
                    {s.is_izin ? (
                      <button
                        type="button"
                        onClick={(event) => { event.stopPropagation(); toggle(s.id) }}
                        className={`rounded-lg px-2.5 py-1 text-[10px] font-black ${isAlfa ? 'bg-blue-100 text-blue-700' : 'bg-red-100 text-red-700'}`}
                      >
                        {isAlfa ? 'Kembalikan IZIN' : 'Override ALFA'}
                      </button>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* FIXED BOTTOM */}
      {kamars.length > 0 && santriKamar.length > 0 && (
        <div className="fixed bottom-[var(--bn)] left-0 right-0 px-4 pb-6 pt-3 bg-gradient-to-t from-slate-100 to-transparent z-40">
          <div className="max-w-lg mx-auto flex gap-3">
            <button onClick={() => setKamarIdx(i => Math.max(0, i - 1))} disabled={kamarIdx === 0}
              className="p-3.5 bg-white border rounded-2xl shadow disabled:opacity-30 active:scale-90">
              <ChevronLeft className="w-5 h-5 text-slate-600"/>
            </button>
            <div className="flex flex-1 items-center justify-center rounded-2xl border bg-white px-2 shadow">
              <AutosaveIndicator status={autosave.status} pendingCount={autosave.pendingCount} onRetry={() => void autosave.flush()} />
            </div>
            <button onClick={() => setKamarIdx(i => Math.min(kamars.length - 1, i + 1))} disabled={kamarIdx === kamars.length - 1}
              className="p-3.5 bg-white border rounded-2xl shadow disabled:opacity-30 active:scale-90">
              <ChevronRight className="w-5 h-5 text-slate-600"/>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
