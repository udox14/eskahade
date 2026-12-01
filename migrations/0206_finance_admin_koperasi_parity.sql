-- 0206 — Admin Koperasi setara Bendahara di modul Sistem Keuangan Baru (permintaan 2026-12-01).
--
-- Server action/service sudah disamakan di kode. Migration ini membuka menu yang sebelumnya
-- hanya untuk Admin/Bendahara/Pimpinan:
--   * Dashboard Keuangan, Status Pembayaran, Rekonsiliasi, Riwayat Transaksi.
-- (Penyaluran, Verifikasi Transfer, Uang Jajan, Laporan, Pengaturan, Loket, Pencairan, Kas Bank
--  sudah memuat admin_koperasi sejak 0166/0199/0201.)
--
-- Hanya MENAMBAH peran yang belum ada (tidak menimpa kustomisasi peran di aplikasi).
-- Idempoten: aman dijalankan ulang. Tidak menyentuh data finansial.

UPDATE fitur_akses
SET roles = json_insert(roles, '$[#]', 'admin_koperasi')
WHERE href IN (
    '/dashboard/keuangan',
    '/dashboard/keuangan/status-pembayaran',
    '/dashboard/keuangan/rekonsiliasi',
    '/dashboard/keuangan/riwayat',
    '/dashboard/keuangan/penyaluran',
    '/dashboard/keuangan/verifikasi-transfer',
    '/dashboard/keuangan/uang-jajan',
    '/dashboard/keuangan/laporan',
    '/dashboard/keuangan/tarif',
    '/dashboard/koperasi/loket',
    '/dashboard/koperasi/pencairan-uang-jajan',
    '/dashboard/koperasi/kas-bank'
  )
  AND json_valid(roles)
  AND NOT EXISTS (SELECT 1 FROM json_each(fitur_akses.roles) WHERE value = 'admin_koperasi');
