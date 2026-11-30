-- 0204_d1_read_optimization_indexes.sql
-- Optimasi row reads D1 berdasarkan audit Cloudflare D1 Insights.
-- Seluruh indeks bersifat aditif dan non-destruktif (IF NOT EXISTS).

-- 1. Optimasi query santri per asrama & kamar dengan ORDER BY nama_lengkap
-- Menghilangkan full scan idx_santri_status_nama (~2.459 baris/run) menjadi seek langsung per kamar (~15-30 baris).
CREATE INDEX IF NOT EXISTS idx_santri_status_asrama_kamar_nama
  ON santri(status_global, asrama, kamar, nama_lengkap);

-- 2. Optimasi lookup penandaan santri keluar pending di halaman Kamar Asrama
-- Menghilangkan scan tabel santri_keluar_tandai tanpa index.
CREATE INDEX IF NOT EXISTS idx_santri_keluar_tandai_status_santri_created
  ON santri_keluar_tandai(status, santri_id, created_at DESC);

-- 3. Optimasi range query penyaluran per bulan di Dashboard Keuangan
CREATE INDEX IF NOT EXISTS idx_finance_distributions_transferred_at
  ON finance_distributions(transferred_at);

-- 4. Optimasi range query top-up/aktivitas uang jajan di Dashboard Keuangan
CREATE INDEX IF NOT EXISTS idx_finance_wallet_ledger_dir_type_created
  ON finance_wallet_ledger(direction, movement_type, created_at);
