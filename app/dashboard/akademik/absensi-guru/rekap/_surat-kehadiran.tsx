'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { FileText, Loader2, PenLine, Printer, Search } from 'lucide-react'
import { toast } from 'sonner'
import { useReactToPrint } from '@/lib/pdf/client'
import { TtdEditorModal, type TtdValue } from '@/components/print/ttd-editor-modal'
import { getRekapDetailGuruBatch, getRekapKinerjaGuru, getSuratKehadiranTtd, saveSuratKehadiranTtd } from './actions'
import { NAMA_BULAN } from './_ui-shared'
import {
  SuratKehadiranLampiran,
  SuratKehadiranLembar,
  type SuratDetail,
  type SuratGuruRow,
  type SuratTtd,
} from './_surat-kehadiran-view'

const pad = (n: number) => String(n).padStart(2, '0')

/** Tanggal hari ini di WIB sebagai { y, m (1-12), d }. */
function todayWib() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date())
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value)
  return { y: get('year'), m: get('month'), d: get('day') }
}

function formatTanggalIndo(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return `${d} ${NAMA_BULAN[m - 1]} ${y}`
}

export function SuratKehadiranTab({
  marhalahId,
  tahunAjaranId,
  badalAsHadir,
}: {
  marhalahId: string
  tahunAjaranId: string
  badalAsHadir: boolean
}) {
  // Default: awal bulan (tgl ≤ 10) → bulan lalu, selain itu bulan berjalan.
  const today = useMemo(todayWib, [])
  const defaultPeriode = today.d <= 10
    ? (today.m === 1 ? { y: today.y - 1, m: 12 } : { y: today.y, m: today.m - 1 })
    : { y: today.y, m: today.m }

  const [bulan, setBulan] = useState(defaultPeriode.m)
  const [tahun, setTahun] = useState(defaultPeriode.y)
  const [ambang, setAmbang] = useState(75)
  const [nomor, setNomor] = useState(`...../AKD-SKH/${today.y}`)
  const [tanggalSurat, setTanggalSurat] = useState(`${today.y}-${pad(today.m)}-${pad(today.d)}`)

  const [rows, setRows] = useState<SuratGuruRow[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState<{
    bulanLabel: string
    badalAsHadir: boolean
    bulan: number
    tahun: number
    start: string
    end: string
  } | null>(null)
  const [details, setDetails] = useState<Record<string, SuratDetail | null>>({})
  const [preparing, setPreparing] = useState(false)
  const [printPending, setPrintPending] = useState(false)

  const [ttd, setTtd] = useState<SuratTtd>({ url: '', x: 0, y: 0, w: 100, nama: 'Dr. KH. Aam Abdussalam, M.Pd.' })
  const [ttdOpen, setTtdOpen] = useState(false)

  useEffect(() => {
    getSuratKehadiranTtd().then(setTtd).catch(() => {})
  }, [])

  // Hasil lama tidak lagi sesuai bila parameter perhitungan berubah.
  useEffect(() => {
    setRows([])
    setSelected(new Set())
    setLoaded(null)
    setDetails({})
  }, [bulan, tahun, marhalahId, tahunAjaranId, badalAsHadir])

  const tahunOptions = useMemo(() => {
    const list: number[] = []
    for (let y = today.y; y >= today.y - 3; y--) list.push(y)
    return list
  }, [today.y])

  const muat = async () => {
    const lastDay = new Date(Date.UTC(tahun, bulan, 0)).getUTCDate()
    const start = `${tahun}-${pad(bulan)}-01`
    const end = `${tahun}-${pad(bulan)}-${pad(lastDay)}`
    setLoading(true)
    try {
      const res = ((await getRekapKinerjaGuru(start, end, marhalahId, badalAsHadir, tahunAjaranId)) || []) as SuratGuruRow[]
      const sorted = [...res].sort((a, b) => a.persentase - b.persentase || a.nama.localeCompare(b.nama))
      setRows(sorted)
      setSelected(new Set(sorted.filter(r => r.persentase < ambang).map(r => String(r.id))))
      setLoaded({ bulanLabel: `${NAMA_BULAN[bulan - 1]} ${tahun}`, badalAsHadir, bulan, tahun, start, end })
      if (sorted.length === 0) toast.info('Tidak ada jadwal mengajar pada bulan ini.')
    } catch {
      toast.error('Gagal memuat rekap kehadiran.')
    } finally {
      setLoading(false)
    }
  }

  const pilihDiBawahAmbang = () => setSelected(new Set(rows.filter(r => r.persentase < ambang).map(r => String(r.id))))
  const toggle = (id: string) => setSelected(prev => {
    const next = new Set(prev)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  const terpilih = rows.filter(r => selected.has(String(r.id)))
  const jumlahDiBawah = rows.filter(r => r.persentase < ambang).length

  const printRef = useRef<HTMLDivElement>(null)
  const handlePrint = useReactToPrint({
    contentRef: printRef,
    documentTitle: `Surat Kehadiran Pengajar ${loaded?.bulanLabel ?? ''}`,
  })

  const saveTtd = async (v: TtdValue) => {
    const res = await saveSuratKehadiranTtd({ url: v.url, x: v.x, y: v.y, w: v.w, nama: v.nama ?? '' })
    if ('error' in res && res.error) {
      toast.error(res.error)
      return
    }
    if ('data' in res && res.data) setTtd(res.data)
    toast.success('Tanda tangan disimpan.')
    setTtdOpen(false)
  }

  // Rincian lampiran diambil saat cetak, hanya untuk guru yang dipilih dan
  // belum pernah diambil pada parameter yang sama.
  const cetak = async () => {
    if (!loaded || terpilih.length === 0) return
    const kurang = terpilih.map(r => String(r.id)).filter(id => !(id in details))
    if (kurang.length > 0) {
      setPreparing(true)
      try {
        const res = await getRekapDetailGuruBatch(loaded.start, loaded.end, kurang, marhalahId, loaded.badalAsHadir, tahunAjaranId)
        setDetails(prev => ({ ...prev, ...(res as Record<string, SuratDetail | null>) }))
      } catch {
        toast.error('Gagal menyiapkan rincian lampiran.')
        setPreparing(false)
        return
      }
      setPreparing(false)
    }
    setPrintPending(true)
  }

  useEffect(() => {
    if (!printPending) return
    setPrintPending(false)
    handlePrint()
  }, [printPending, handlePrint])

  const meta = {
    bulanLabel: loaded?.bulanLabel ?? '',
    tahun: loaded?.tahun ?? tahun,
    bulan: loaded?.bulan ?? bulan,
    nomor,
    tanggalSurat: formatTanggalIndo(tanggalSurat),
    badalAsHadir: loaded?.badalAsHadir ?? badalAsHadir,
  }

  return (
    <div className="space-y-4">
      <div className="bg-white p-5 rounded-xl border shadow-sm space-y-4">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Bulan</label>
            <select value={bulan} onChange={e => setBulan(Number(e.target.value))} className="w-full p-2 border border-slate-200 rounded-xl text-sm bg-white">
              {NAMA_BULAN.map((nama, i) => <option key={nama} value={i + 1}>{nama}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Tahun</label>
            <select value={tahun} onChange={e => setTahun(Number(e.target.value))} className="w-full p-2 border border-slate-200 rounded-xl text-sm bg-white">
              {tahunOptions.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Ambang (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              value={ambang}
              onChange={e => setAmbang(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
              className="w-full p-2 border border-slate-200 rounded-xl text-sm"
            />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Nomor Surat</label>
            <input value={nomor} onChange={e => setNomor(e.target.value)} className="w-full p-2 border border-slate-200 rounded-xl text-sm" />
          </div>
          <div>
            <label className="text-xs font-bold text-slate-500 uppercase block mb-1">Tanggal Surat</label>
            <input type="date" value={tanggalSurat} onChange={e => setTanggalSurat(e.target.value)} className="w-full p-2 border border-slate-200 rounded-xl text-sm" />
          </div>
          <div className="flex items-end">
            <button
              onClick={muat}
              disabled={loading}
              className="w-full bg-indigo-600 text-white px-4 py-2 rounded-lg font-bold shadow hover:bg-indigo-700 disabled:opacity-50 flex items-center justify-center gap-2 h-[38px]"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              Muat Data
            </button>
          </div>
        </div>
        <div className="flex flex-col gap-3 rounded-lg border border-slate-100 bg-slate-50 p-3 md:flex-row md:items-center md:justify-between">
          <p className="text-xs text-slate-600">
            Badal dihitung <b>{badalAsHadir ? 'hadir' : 'tidak hadir'}</b> (ikuti Opsi Perhitungan di atas). Penanda tangan: <b>{ttd.nama}</b>
            {!ttd.url && <span className="text-amber-700"> (gambar tanda tangan belum diunggah)</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setTtdOpen(true)}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              <PenLine className="h-3.5 w-3.5" /> TTD Wakil Pimpinan
            </button>
            <button
              onClick={cetak}
              disabled={terpilih.length === 0 || preparing}
              className="flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow hover:bg-indigo-700 disabled:opacity-50"
            >
              {preparing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Printer className="h-3.5 w-3.5" />}
              {preparing ? 'Menyiapkan rincian...' : `Cetak Surat (${terpilih.length} guru)`}
            </button>
          </div>
        </div>
      </div>

      <div className="bg-white border rounded-xl shadow-sm overflow-hidden">
        {!loaded ? (
          <div className="flex flex-col items-center justify-center py-28 text-slate-400">
            <FileText className="w-16 h-16 mb-4 text-slate-200" />
            <p>Pilih bulan lalu klik <b>Muat Data</b>.</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="py-28 text-center text-slate-400">Tidak ada jadwal mengajar pada {loaded.bulanLabel}.</div>
        ) : (
          <>
            <div className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-600">
                <b>{jumlahDiBawah}</b> dari {rows.length} guru di bawah {ambang}% pada {loaded.bulanLabel}. <b>{terpilih.length}</b> dipilih untuk dicetak.
              </p>
              <div className="flex gap-2">
                <button onClick={pilihDiBawahAmbang} className="rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-600 hover:bg-indigo-100">Pilih di bawah ambang</button>
                <button onClick={() => setSelected(new Set())} className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-200">Kosongkan</button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3 w-10" />
                    <th className="px-4 py-3">Nama Guru</th>
                    <th className="px-4 py-3">Jadwal</th>
                    <th className="px-4 py-3 text-center">Wajib</th>
                    <th className="px-4 py-3 text-center">Hadir</th>
                    <th className="px-4 py-3 text-center">Badal</th>
                    <th className="px-4 py-3 text-center">Alfa</th>
                    <th className="px-4 py-3 text-right">Kehadiran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map(row => {
                    const id = String(row.id)
                    const rendah = row.persentase < ambang
                    return (
                      <tr key={id} onClick={() => toggle(id)} className={`cursor-pointer hover:bg-indigo-50/40 ${selected.has(id) ? 'bg-indigo-50/30' : ''}`}>
                        <td className="px-4 py-3">
                          <input type="checkbox" checked={selected.has(id)} onChange={() => toggle(id)} onClick={e => e.stopPropagation()} className="h-4 w-4 accent-indigo-600" />
                        </td>
                        <td className="px-4 py-3 font-bold text-slate-800">{row.nama}</td>
                        <td className="px-4 py-3 text-[11px] text-slate-500 max-w-xs">{row.kelas_ajar}</td>
                        <td className="px-4 py-3 text-center">{row.total_wajib}</td>
                        <td className="px-4 py-3 text-center text-green-600 font-bold">{row.hadir}</td>
                        <td className="px-4 py-3 text-center text-yellow-600 font-bold">{row.badal}</td>
                        <td className="px-4 py-3 text-center text-red-600 font-bold">{row.kosong}</td>
                        <td className={`px-4 py-3 text-right text-base font-extrabold ${rendah ? 'text-red-600' : 'text-slate-700'}`}>{row.persentase}%</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <div className="hidden">
        <div ref={printRef}>
          <style>{`
            @page { size: 215mm 330mm; margin: 10mm 12mm; }
            @media print {
              body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              .surat-kehadiran-sheet:last-child { break-after: auto !important; page-break-after: auto !important; }
            }
          `}</style>
          {terpilih.map(guru => (
            <Fragment key={guru.id}>
              <SuratKehadiranLembar guru={guru} meta={meta} ttd={ttd} />
              <SuratKehadiranLampiran guru={guru} meta={meta} detail={details[String(guru.id)] ?? null} />
            </Fragment>
          ))}
        </div>
      </div>

      <TtdEditorModal
        open={ttdOpen}
        title="Tanda Tangan Surat Kehadiran"
        subtitle="Wakil Pimpinan Bid. Akademik — berlaku untuk semua surat kehadiran pengajar."
        previewName={ttd.nama}
        initial={ttd}
        editableName
        nameLabel="Nama Penanda Tangan"
        uploadFolder="ttd-akademik"
        onClose={() => setTtdOpen(false)}
        onSave={saveTtd}
      />
    </div>
  )
}
