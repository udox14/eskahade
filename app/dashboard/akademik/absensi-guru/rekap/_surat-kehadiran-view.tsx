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
  nomor: string
  tanggalSurat: string // sudah terformat, mis. "30 November 2026"
  badalAsHadir: boolean
}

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

const cell: CSSProperties = { border: '1px solid #000', padding: '2px 6px' }

export function SuratKehadiranLembar({ guru, meta, ttd }: { guru: SuratGuruRow; meta: SuratMeta; ttd: SuratTtd }) {
  const tidakHadir = meta.badalAsHadir ? guru.kosong : guru.kosong + guru.badal
  const terhitungHadir = meta.badalAsHadir ? guru.hadir + guru.badal : guru.hadir

  return (
    <div
      className="surat-kehadiran-sheet"
      style={{
        fontFamily: '"Times New Roman", Times, serif',
        fontSize: '12pt',
        lineHeight: 1.35,
        color: '#000',
        background: '#fff',
        breakAfter: 'page',
        pageBreakAfter: 'always',
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/kop-pesantren.png" alt="Kop Surat" style={{ width: '100%', maxHeight: '130px', objectFit: 'contain', display: 'block' }} />

      <div style={{ padding: '0 6mm' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '10px', gap: '16px' }}>
          <table style={{ borderCollapse: 'collapse' }}>
            <tbody>
              <tr><td style={{ paddingRight: '8px' }}>Nomor</td><td>: {meta.nomor || '.................................'}</td></tr>
              <tr><td style={{ paddingRight: '8px' }}>Lampiran</td><td>: 1 (satu) rekapitulasi</td></tr>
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

        <p style={{ margin: '10px 0 6px', fontStyle: 'italic' }}>Assalāmu&apos;alaikum warahmatullāhi wabarakātuh.</p>

        <div style={{ textAlign: 'justify' }}>
          <p style={{ margin: '0 0 5px', textIndent: '1.2cm' }}>
            Dalam rangka menjaga keteraturan kegiatan pengajian serta meningkatkan kualitas pelaksanaan tugas pengajar, kami akan melakukan rekapitulasi kehadiran pengajar secara berkala setiap bulan.
          </p>
          <p style={{ margin: '0 0 5px', textIndent: '1.2cm' }}>
            Rekapitulasi ini memuat jumlah jadwal pengajian, jumlah kehadiran, serta persentase kehadiran masing-masing pengajar selama satu bulan.
          </p>
          <p style={{ margin: '0 0 5px', textIndent: '1.2cm' }}>
            Adapun laporan kehadiran untuk bulan <b>{meta.bulanLabel}</b> kami sampaikan sebagaimana terlampir.
          </p>
          <p style={{ margin: '0 0 5px', textIndent: '1.2cm' }}>
            Laporan ini disampaikan sebagai bahan informasi, monitoring, dan evaluasi bersama, serta sebagai upaya menjaga keberlangsungan kegiatan pengajian dan amanah pengajaran di lingkungan pesantren.
          </p>
          <p style={{ margin: '0 0 5px', textIndent: '1.2cm' }}>
            Kami mengharapkan kepada seluruh pengajar untuk senantiasa memperhatikan jadwal pengajian, hadir tepat waktu, serta melaksanakan tugas pengajaran dengan penuh tanggung jawab. Apabila terdapat ketidakhadiran karena suatu halangan, diharapkan dapat menitipkan kelas kepada asisten pengajar sesuai dengan ketentuan yang berlaku.
          </p>
          <p style={{ margin: '0 0 5px', textIndent: '1.2cm' }}>
            Demikian pemberitahuan ini disampaikan. Atas perhatian, kerja sama, dan dedikasi Bapak/Ibu dalam melaksanakan amanah pengajaran di pesantren, kami sampaikan <i>jazākumullāhu khairan katsīran</i>.
          </p>
        </div>

        <p style={{ margin: '4px 0 0', fontStyle: 'italic' }}>Wassalāmu&apos;alaikum warahmatullāhi wabarakātuh.</p>

        {/* Blok tanda tangan */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '10px', breakInside: 'avoid' }}>
          <div style={{ position: 'relative', textAlign: 'center', minWidth: '300px', height: '125px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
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

        {/* Lampiran */}
        <div style={{ marginTop: '8px', breakInside: 'avoid', fontSize: '10.5pt' }}>
          <p style={{ margin: '0 0 4px', fontWeight: 'bold' }}>Lampiran: Rekapitulasi Kehadiran Pengajar Bulan {meta.bulanLabel}</p>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              <tr><td style={{ ...cell, width: '42%' }}>Nama Pengajar</td><td style={{ ...cell, fontWeight: 'bold' }}>{guru.nama}</td></tr>
              <tr><td style={cell}>Jadwal Mengajar</td><td style={cell}>{guru.kelas_ajar || '-'}</td></tr>
              <tr><td style={cell}>Jumlah Jadwal Pengajian</td><td style={cell}>{guru.total_wajib} waktu</td></tr>
              <tr><td style={cell}>Hadir Langsung</td><td style={cell}>{guru.hadir} waktu</td></tr>
              <tr><td style={cell}>Dititipkan ke Asisten (Badal)</td><td style={cell}>{guru.badal} waktu</td></tr>
              <tr><td style={cell}>Jumlah Kehadiran</td><td style={cell}>{terhitungHadir} waktu</td></tr>
              <tr><td style={cell}>Tidak Hadir</td><td style={cell}>{tidakHadir} waktu</td></tr>
              <tr><td style={{ ...cell, fontWeight: 'bold' }}>Persentase Kehadiran</td><td style={{ ...cell, fontWeight: 'bold' }}>{guru.persentase}%</td></tr>
            </tbody>
          </table>
          <p style={{ margin: '4px 0 0', fontSize: '9.5pt', fontStyle: 'italic' }}>
            Catatan: {meta.badalAsHadir
              ? 'kelas yang dititipkan kepada asisten pengajar (badal) dihitung sebagai hadir.'
              : 'kelas yang dititipkan kepada asisten pengajar (badal) tidak dihitung sebagai hadir.'}
          </p>
        </div>
      </div>
    </div>
  )
}
