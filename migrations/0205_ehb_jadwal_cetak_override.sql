-- 0205_ehb_jadwal_cetak_override.sql
-- Override nama kitab pada cetak Jadwal EHB disimpan per event.
-- original_name = nama kitab asli saat override dibuat; jika jadwal berubah
-- (nama asli tidak sama lagi) override dianggap kedaluwarsa dan tidak dipakai.
-- Aditif, non-destruktif.
CREATE TABLE IF NOT EXISTS ehb_jadwal_cetak_override (
  ehb_event_id  INTEGER NOT NULL,
  tanggal       TEXT    NOT NULL,
  sesi_id       INTEGER NOT NULL,
  column_id     TEXT    NOT NULL,
  teks          TEXT    NOT NULL,
  original_name TEXT    NOT NULL DEFAULT '',
  updated_at    TEXT    NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (ehb_event_id, tanggal, sesi_id, column_id)
);
