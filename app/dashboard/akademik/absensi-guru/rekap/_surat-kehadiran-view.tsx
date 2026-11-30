'use client'

import type { CSSProperties } from 'react'

export type SuratGuruRow = {
  id: string
  nama: string
  kelas_ajar: string
  total_wajib: number
  hadir: number
  badal: number
  kosong: number
  persentase: number
}

export type SuratTtd = { url: string; x: number; y: number; w: number; nama: string }

export type SuratMeta = {
  bulanLabel: string // mis. "November 2026"
  tahun: number
  bulan: number // 1-12
  nomor: string
  tanggalSurat: string // sudah terformat, mis. "30 November 2026"
  badalAsHadir: boolean
}

type Breakdown = {
  wajib: number
  hadir: number
  badal: number
  kosong: number
  persentase: number
}

export type SuratDetail = {
  rentang_efektif?: { start: string; end: string; dipangkas: boolean }
  total: Breakdown
  per_sesi: Record<'shubuh' | 'ashar' | 'maghrib', Breakdown>
  detail: Array<{
    tanggal: string
    hari: string
    sesi: 'shubuh' | 'ashar' | 'maghrib'
    sesi_label: string
    kelas: string
    status: 'H' | 'B' | 'A'
  }>
}

// ─── Lembar 1: Surat ─────────────────────────────────────────────────────────

// Posisi TTD mengikuti pola rapor: titik acuan di tengah bawah blok tanda tangan.
function ttdStyle(t: SuratTtd): CSSProperties {
  return {
    position: 'absolute',
    left: '50%',
    bottom: '24px',
    transform: `translate(calc(-50% + ${t.x}px), ${t.y}px)`,
    width: `${t.w}px`,
    height: 'auto',
    zIndex: 10,
    pointerEvents: 'none',
  }
}

const pageBreak: CSSProperties = { breakAfter: 'page', pageBreakAfter: 'always' }

const paragraf: CSSProperties = { margin: '0 0 8px', textIndent: '1.2cm' }

export function SuratKehadiranLembar({ guru, meta, ttd }: { guru: SuratGuruRow; meta: SuratMeta; ttd: SuratTtd }) {
  return (
    <div
      className="surat-kehadiran-sheet"
      style={{
        fontFamily: '"Times New Roman", Times, serif',
        fontSize: '12pt',
        lineHeight: 1.5,
        color: '#000',
        background: '#fff',
        ...pageBreak,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/kop-pesantren.png" alt="Kop Surat" style={{ width: '100%', maxHeight: '140px', objectFit: 'contain', display: 'block' }} />

      <div style={{ padding: '0 6mm' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '9mm', gap: '16px' }}>
          <table style={{ borderCollapse: 'collapse' }}>
            <tbody>
              <tr><td style={{ paddingRight: '8px' }}>Nomor</td><td>: {meta.nomor || '.................................'}</td></tr>
              <tr><td style={{ paddingRight: '8px' }}>Lampiran</td><td>: 1 (satu) lembar</td></tr>
              <tr><td style={{ paddingRight: '8px', verticalAlign: 'top' }}>Perihal</td><td>: <b>Rekapitulasi Kehadiran Pengajar</b></td></tr>
            </tbody>
          </table>
          <div style={{ minWidth: '38%' }}>
            <p style={{ margin: 0 }}>Kepada Yth.</p>
            <p style={{ margin: 0, fontWeight: 'bold' }}>{guru.nama}</p>
            <p style={{ margin: 0 }}>Pengajar Pondok Pesantren Sukahideng</p>
            <p style={{ margin: 0 }}>di Tempat</p>
          </div>
        </div>

        <p style={{ margin: '8mm 0 8px', fontStyle: 'italic' }}>Assalāmu&apos;alaikum warahmatullāhi wabarakātuh.</p>

        <div style={{ textAlign: 'justify' }}>
          <p style={paragraf}>
            Dalam rangka menjaga keteraturan kegiatan pengajian serta meningkatkan kualitas pelaksanaan tugas pengajar, kami akan melakukan rekapitulasi kehadiran pengajar secara berkala setiap bulan.
          </p>
          <p style={paragraf}>
            Rekapitulasi ini memuat jumlah jadwal pengajian, jumlah kehadiran, serta persentase kehadiran masing-masing pengajar selama satu bulan.
          </p>
          <p style={paragraf}>
            Adapun laporan kehadiran untuk bulan <b>{meta.bulanLabel}</b> kami sampaikan sebagaimana terlampir.
          </p>
          <p style={paragraf}>
            Laporan ini disampaikan sebagai bahan informasi, monitoring, dan evaluasi bersama, serta sebagai upaya menjaga keberlangsungan kegiatan pengajian dan amanah pengajaran di lingkungan pesantren.
          </p>
          <p style={paragraf}>
            Kami mengharapkan kepada seluruh pengajar untuk senantiasa memperhatikan jadwal pengajian, hadir tepat waktu, serta melaksanakan tugas pengajaran dengan penuh tanggung jawab. Apabila terdapat ketidakhadiran karena suatu halangan, diharapkan dapat menitipkan kelas kepada asisten pengajar sesuai dengan ketentuan yang berlaku.
          </p>
          <p style={paragraf}>
            Demikian pemberitahuan ini disampaikan. Atas perhatian, kerja sama, dan dedikasi Bapak/Ibu dalam melaksanakan amanah pengajaran di pesantren, kami sampaikan <i>jazākumullāhu khairan katsīran</i>.
          </p>
        </div>

        <p style={{ margin: '4px 0 0', fontStyle: 'italic' }}>Wassalāmu&apos;alaikum warahmatullāhi wabarakātuh.</p>

        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '8mm', breakInside: 'avoid' }}>
          <div style={{ position: 'relative', textAlign: 'center', minWidth: '300px', height: '150px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            <div>
              <p style={{ margin: 0 }}>Sukahideng, {meta.tanggalSurat}</p>
              <p style={{ margin: 0 }}>Wakil Pimpinan Bid. Akademik,</p>
            </div>
            {ttd.url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={ttd.url} alt="TTD" style={ttdStyle(ttd)} />
            ) : null}
            <p style={{ margin: 0, fontWeight: 'bold', textDecoration: 'underline', position: 'relative', zIndex: 1 }}>{ttd.nama}</p>
          </div>
        </div>
      </div>
    </div>
  )
}

// ─── Lembar 2: Lampiran ──────────────────────────────────────────────────────
// Sengaja bergaya sama dengan surat (serif, hitam, tabel bergaris tipis) supaya
// terbaca sebagai satu dokumen.

const SESI_URUT = ['shubuh', 'ashar', 'maghrib'] as const
const SESI_LABEL = { shubuh: 'Shubuh', ashar: 'Ashar', maghrib: 'Maghrib' } as const
const HARI_SINGKAT = ['Ah', 'Sn', 'Sl', 'Rb', 'Km', 'Jm', 'Sb']
const HARI_PANJANG = ['Ahad', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
const KETERANGAN = { H: 'Hadir', B: 'Badal', A: 'Alfa' } as const

const pad = (n: number) => String(n).padStart(2, '0')

function hariIndex(iso: string) {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay()
}

const bordered: CSSProperties = { border: '1px solid #000', padding: '3px 6px' }
const headCell: CSSProperties = { ...bordered, fontWeight: 'bold', textAlign: 'center', background: '#f2f2f2' }
const subJudul: CSSProperties = { margin: '14px 0 5px', fontWeight: 'bold' }

export function SuratKehadiranLampiran({
  guru,
  meta,
  detail,
}: {
  guru: SuratGuruRow
  meta: SuratMeta
  detail: SuratDetail | null
}) {
  const jumlahHari = new Date(Date.UTC(meta.tahun, meta.bulan, 0)).getUTCDate()
  const tanggalList = Array.from({ length: jumlahHari }, (_, i) => `${meta.tahun}-${pad(meta.bulan)}-${pad(i + 1)}`)
  const namaBulan = meta.bulanLabel.split(' ')[0]

  const total: Breakdown = detail?.total ?? {
    wajib: guru.total_wajib,
    hadir: guru.hadir,
    badal: guru.badal,
    kosong: guru.kosong,
    persentase: guru.persentase,
  }
  const rows = detail?.detail ?? []
  const sesiAktif = SESI_URUT.filter(s => (detail?.per_sesi[s]?.wajib ?? 0) > 0)

  // Rincian harian: satu baris per jadwal (waktu + kelas), satu kolom per tanggal.
  const jadwalMap = new Map<string, { kelas: string; sesi: typeof SESI_URUT[number]; cells: Map<string, 'H' | 'B' | 'A'> }>()
  const prioritas = { A: 3, B: 2, H: 1 } as const
  for (const r of rows) {
    const key = `${r.sesi}|${r.kelas}`
    if (!jadwalMap.has(key)) jadwalMap.set(key, { kelas: r.kelas, sesi: r.sesi, cells: new Map() })
    const cells = jadwalMap.get(key)!.cells
    const prev = cells.get(r.tanggal)
    if (!prev || prioritas[r.status] > prioritas[prev]) cells.set(r.tanggal, r.status)
  }
  const jadwalRows = [...jadwalMap.values()].sort(
    (a, b) => SESI_URUT.indexOf(a.sesi) - SESI_URUT.indexOf(b.sesi) || a.kelas.localeCompare(b.kelas, 'id')
  )

  const tidakHadirRows = rows.filter(r => r.status !== 'H')

  return (
    <div
      className="surat-kehadiran-sheet"
      style={{
        fontFamily: '"Times New Roman", Times, serif',
        fontSize: '11pt',
        lineHeight: 1.4,
        color: '#000',
        background: '#fff',
        ...pageBreak,
      }}
    >
      <div style={{ padding: '0 6mm' }}>
        <table style={{ borderCollapse: 'collapse', fontSize: '10.5pt' }}>
          <tbody>
            <tr><td style={{ paddingRight: '8px' }} colSpan={2}>Lampiran Surat</td></tr>
            <tr><td style={{ paddingRight: '8px' }}>Nomor</td><td>: {meta.nomor || '.................................'}</td></tr>
            <tr><td style={{ paddingRight: '8px' }}>Tanggal</td><td>: {meta.tanggalSurat}</td></tr>
          </tbody>
        </table>

        <div style={{ textAlign: 'center', margin: '10mm 0 6mm' }}>
          <p style={{ margin: 0, fontWeight: 'bold', fontSize: '12pt', textDecoration: 'underline' }}>REKAPITULASI KEHADIRAN PENGAJAR</p>
          <p style={{ margin: 0 }}>Bulan {meta.bulanLabel}</p>
        </div>

        <table style={{ borderCollapse: 'collapse' }}>
          <tbody>
            <tr><td style={{ width: '42mm', verticalAlign: 'top' }}>Nama Pengajar</td><td style={{ verticalAlign: 'top' }}>: <b>{guru.nama}</b></td></tr>
            <tr><td style={{ verticalAlign: 'top' }}>Jadwal Mengajar</td><td style={{ verticalAlign: 'top' }}>: {guru.kelas_ajar || '-'}</td></tr>
            <tr><td style={{ verticalAlign: 'top' }}>Persentase Kehadiran</td><td style={{ verticalAlign: 'top' }}>: <b>{total.persentase}%</b></td></tr>
          </tbody>
        </table>

        <p style={subJudul}>A. Rekapitulasi</p>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10.5pt' }}>
          <thead>
            <tr>
              <th style={{ ...headCell, textAlign: 'left' }}>Waktu Pengajian</th>
              <th style={headCell}>Jumlah Jadwal</th>
              <th style={headCell}>Hadir</th>
              <th style={headCell}>Badal</th>
              <th style={headCell}>Alfa</th>
              <th style={headCell}>Persentase</th>
            </tr>
          </thead>
          <tbody>
            {sesiAktif.map(s => {
              const b = detail!.per_sesi[s]
              return (
                <tr key={s}>
                  <td style={bordered}>{SESI_LABEL[s]}</td>
                  <td style={{ ...bordered, textAlign: 'center' }}>{b.wajib}</td>
                  <td style={{ ...bordered, textAlign: 'center' }}>{b.hadir}</td>
                  <td style={{ ...bordered, textAlign: 'center' }}>{b.badal}</td>
                  <td style={{ ...bordered, textAlign: 'center' }}>{b.kosong}</td>
                  <td style={{ ...bordered, textAlign: 'center' }}>{b.persentase}%</td>
                </tr>
              )
            })}
            <tr style={{ fontWeight: 'bold' }}>
              <td style={bordered}>Jumlah</td>
              <td style={{ ...bordered, textAlign: 'center' }}>{total.wajib}</td>
              <td style={{ ...bordered, textAlign: 'center' }}>{total.hadir}</td>
              <td style={{ ...bordered, textAlign: 'center' }}>{total.badal}</td>
              <td style={{ ...bordered, textAlign: 'center' }}>{total.kosong}</td>
              <td style={{ ...bordered, textAlign: 'center' }}>{total.persentase}%</td>
            </tr>
          </tbody>
        </table>

        <p style={subJudul}>B. Rincian Harian</p>
        <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '8pt' }}>
          <colgroup>
            <col style={{ width: '30mm' }} />
            {tanggalList.map(t => <col key={t} />)}
          </colgroup>
          <thead>
            <tr>
              <th style={{ ...headCell, padding: '2px 4px', textAlign: 'left' }} rowSpan={2}>Jadwal</th>
              {tanggalList.map(t => (
                <th key={t} style={{ ...headCell, padding: '1px 0' }}>{Number(t.slice(8))}</th>
              ))}
            </tr>
            <tr>
              {tanggalList.map(t => (
                <th key={t} style={{ ...headCell, padding: '1px 0', fontWeight: 'normal', fontSize: '6.5pt' }}>{HARI_SINGKAT[hariIndex(t)]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {jadwalRows.length === 0 ? (
              <tr><td colSpan={tanggalList.length + 1} style={{ ...bordered, textAlign: 'center' }}>{detail ? 'Tidak ada rincian jadwal.' : 'Rincian tidak tersedia.'}</td></tr>
            ) : jadwalRows.map(j => (
              <tr key={`${j.sesi}|${j.kelas}`}>
                <td style={{ ...bordered, padding: '2px 4px', lineHeight: 1.15 }}>
                  <div>{SESI_LABEL[j.sesi]}</div>
                  <div style={{ fontSize: '7pt', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.kelas}</div>
                </td>
                {tanggalList.map(t => {
                  const st = j.cells.get(t)
                  return (
                    <td
                      key={t}
                      style={{
                        border: '1px solid #000',
                        textAlign: 'center',
                        padding: 0,
                        fontWeight: st && st !== 'H' ? 'bold' : 'normal',
                        background: st ? '#fff' : '#e6e6e6',
                      }}
                    >
                      {st ?? ''}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p style={{ margin: '3px 0 0', fontSize: '8.5pt', fontStyle: 'italic' }}>
          Keterangan: H = Hadir, B = Badal (dititipkan kepada asisten pengajar), A = Alfa; kolom berarsir = tidak ada jadwal / libur
          {detail?.rentang_efektif?.dipangkas ? ' atau belum terjadi' : ''}.
        </p>

        <p style={subJudul}>C. Daftar Ketidakhadiran</p>
        {!detail ? (
          <p style={{ margin: 0 }}>Rincian tidak tersedia.</p>
        ) : tidakHadirRows.length === 0 ? (
          <p style={{ margin: 0 }}>Tidak terdapat alfa maupun badal pada bulan {namaBulan}.</p>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '10pt' }}>
            <thead>
              <tr>
                <th style={{ ...headCell, width: '8%' }}>No</th>
                <th style={{ ...headCell, width: '28%' }}>Hari, Tanggal</th>
                <th style={{ ...headCell, width: '14%' }}>Waktu</th>
                <th style={headCell}>Kelas</th>
                <th style={{ ...headCell, width: '14%' }}>Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {tidakHadirRows.map((r, i) => (
                <tr key={`${r.tanggal}-${r.sesi}-${r.kelas}`} style={{ breakInside: 'avoid' }}>
                  <td style={{ ...bordered, padding: '1.5px 6px', textAlign: 'center' }}>{i + 1}</td>
                  <td style={{ ...bordered, padding: '1.5px 6px' }}>{HARI_PANJANG[hariIndex(r.tanggal)]}, {Number(r.tanggal.slice(8))} {namaBulan}</td>
                  <td style={{ ...bordered, padding: '1.5px 6px' }}>{r.sesi_label}</td>
                  <td style={{ ...bordered, padding: '1.5px 6px' }}>{r.kelas}</td>
                  <td style={{ ...bordered, padding: '1.5px 6px', textAlign: 'center' }}>{KETERANGAN[r.status]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <p style={{ margin: '8px 0 0', fontSize: '9pt', fontStyle: 'italic' }}>
          Persentase kehadiran = {meta.badalAsHadir ? '(hadir + badal)' : 'hadir'} ÷ jumlah jadwal pengajian.
        </p>
      </div>
    </div>
  )
}
