-- 0207_kitab_primary_migration.sql
-- Memindahkan entitas utama akademik & EHB dari mapel_id ke kitab_id secara non-destruktif.
-- Tabel mapel dipertahankan sebagai Label Rapor pada tabel kitab (kitab.mapel_id).
--
-- D1 selalu mengaktifkan foreign_keys dan menjalankan file ini sebagai 1 transaksi,
-- sehingga rebuild tabel memakai pola aman: copy-aside -> drop -> rename -> re-insert
-- disertai validasi row-count (_migration_0207_rowcheck).

PRAGMA defer_foreign_keys = on;

CREATE TABLE _migration_0207_rowcheck (
  name TEXT NOT NULL,
  ok   INTEGER NOT NULL CHECK (ok = 1)
);

-- ============================================================================
-- 1. NILAI AKADEMIK (additive ALTER TABLE + backfill + partial UNIQUE indexes)
-- ============================================================================
ALTER TABLE nilai_akademik ADD COLUMN kitab_id INTEGER REFERENCES kitab(id);

DROP INDEX IF EXISTS uq_nilai_akademik_riwayat_mapel_semester;

UPDATE nilai_akademik
SET kitab_id = COALESCE(
  (
    SELECT rkp.kitab_id
    FROM riwayat_pendidikan rp
    JOIN rapor_kitab_pilihan rkp ON rkp.kelas_id = rp.kelas_id AND rkp.mapel_id = nilai_akademik.mapel_id
    JOIN kitab kt ON kt.id = rkp.kitab_id AND kt.mapel_id = nilai_akademik.mapel_id
    WHERE rp.id = nilai_akademik.riwayat_pendidikan_id
    LIMIT 1
  ),
  (
    SELECT gka.kitab_id
    FROM riwayat_pendidikan rp
    JOIN kelas k ON k.id = rp.kelas_id
    JOIN guru_kitab_assignment gka
      ON gka.kelas_id = rp.kelas_id
     AND gka.tahun_ajaran_id = k.tahun_ajaran_id
     AND gka.is_active = 1
    JOIN kitab kt ON kt.id = gka.kitab_id AND kt.mapel_id = nilai_akademik.mapel_id
    WHERE rp.id = nilai_akademik.riwayat_pendidikan_id
    ORDER BY kt.id ASC
    LIMIT 1
  ),
  (
    SELECT kt.id
    FROM riwayat_pendidikan rp
    JOIN kelas k ON k.id = rp.kelas_id
    JOIN kitab kt
      ON kt.marhalah_id = k.marhalah_id
     AND kt.tahun_ajaran_id = k.tahun_ajaran_id
     AND kt.mapel_id = nilai_akademik.mapel_id
    WHERE rp.id = nilai_akademik.riwayat_pendidikan_id
    ORDER BY kt.id ASC
    LIMIT 1
  )
)
WHERE kitab_id IS NULL AND mapel_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_nilai_akademik_riwayat_kitab_semester
  ON nilai_akademik(riwayat_pendidikan_id, kitab_id, semester)
  WHERE kitab_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_nilai_akademik_legacy_mapel
  ON nilai_akademik(riwayat_pendidikan_id, mapel_id, semester)
  WHERE kitab_id IS NULL AND mapel_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_nilai_akademik_kitab
  ON nilai_akademik(kitab_id, semester);

-- ============================================================================
-- 2. NILAI HARIAN SESI (copy-aside rebuild agar mapel_id nullable + kitab_id)
--    nilai_harian_detail punya ON DELETE CASCADE ke nilai_harian_sesi,
--    sehingga ikut disalin ke tabel sementara lalu dipulihkan + rowcheck.
-- ============================================================================
CREATE TABLE _tmp_nilai_harian_detail_0207 AS
SELECT * FROM nilai_harian_detail;

CREATE TABLE _tmp_nilai_harian_sesi_0207 AS
SELECT
  nhs.id,
  nhs.kelas_id,
  COALESCE(
    (
      SELECT gka.kitab_id
      FROM kelas k
      JOIN guru_kitab_assignment gka
        ON gka.kelas_id = nhs.kelas_id
       AND gka.tahun_ajaran_id = COALESCE(nhs.tahun_ajaran_id, k.tahun_ajaran_id)
       AND gka.is_active = 1
      JOIN kitab kt ON kt.id = gka.kitab_id AND kt.mapel_id = nhs.mapel_id
      WHERE k.id = nhs.kelas_id
      ORDER BY kt.id ASC
      LIMIT 1
    ),
    (
      SELECT kt.id
      FROM kelas k
      JOIN kitab kt
        ON kt.marhalah_id = k.marhalah_id
       AND kt.tahun_ajaran_id = COALESCE(nhs.tahun_ajaran_id, k.tahun_ajaran_id)
       AND kt.mapel_id = nhs.mapel_id
      WHERE k.id = nhs.kelas_id
      ORDER BY kt.id ASC
      LIMIT 1
    )
  ) AS kitab_id,
  nhs.mapel_id,
  nhs.guru_id,
  nhs.tahun_ajaran_id,
  nhs.tanggal,
  nhs.nama_sesi,
  nhs.kkm,
  nhs.deskripsi,
  nhs.created_by,
  nhs.created_at,
  nhs.updated_at
FROM nilai_harian_sesi nhs;

CREATE TABLE nilai_harian_sesi_new (
  id               TEXT PRIMARY KEY,
  kelas_id         TEXT NOT NULL REFERENCES kelas(id) ON DELETE CASCADE,
  kitab_id         INTEGER REFERENCES kitab(id),
  mapel_id         INTEGER REFERENCES mapel(id),
  guru_id          INTEGER REFERENCES data_guru(id),
  tahun_ajaran_id  INTEGER REFERENCES tahun_ajaran(id),
  tanggal          TEXT NOT NULL,
  nama_sesi        TEXT NOT NULL,
  kkm              INTEGER NOT NULL DEFAULT 0,
  deskripsi        TEXT,
  created_by       TEXT REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

DROP TABLE nilai_harian_sesi;
ALTER TABLE nilai_harian_sesi_new RENAME TO nilai_harian_sesi;

INSERT INTO nilai_harian_sesi (
  id, kelas_id, kitab_id, mapel_id, guru_id, tahun_ajaran_id,
  tanggal, nama_sesi, kkm, deskripsi, created_by, created_at, updated_at
)
SELECT
  id, kelas_id, kitab_id, mapel_id, guru_id, tahun_ajaran_id,
  tanggal, nama_sesi, kkm, deskripsi, created_by, created_at, updated_at
FROM _tmp_nilai_harian_sesi_0207;

INSERT OR IGNORE INTO nilai_harian_detail (
  id, sesi_id, riwayat_pendidikan_id, nilai, created_at, updated_at
)
SELECT
  id, sesi_id, riwayat_pendidikan_id, nilai, created_at, updated_at
FROM _tmp_nilai_harian_detail_0207;

INSERT INTO _migration_0207_rowcheck (name, ok)
SELECT 'nilai_harian_sesi',
       CASE WHEN (SELECT COUNT(*) FROM nilai_harian_sesi) = (SELECT COUNT(*) FROM _tmp_nilai_harian_sesi_0207) THEN 1 ELSE 0 END;

INSERT INTO _migration_0207_rowcheck (name, ok)
SELECT 'nilai_harian_detail',
       CASE WHEN (SELECT COUNT(*) FROM nilai_harian_detail) = (SELECT COUNT(*) FROM _tmp_nilai_harian_detail_0207) THEN 1 ELSE 0 END;

DROP TABLE _tmp_nilai_harian_detail_0207;
DROP TABLE _tmp_nilai_harian_sesi_0207;

CREATE INDEX IF NOT EXISTS idx_nilai_harian_sesi_kelas_kitab
  ON nilai_harian_sesi(kelas_id, kitab_id, tanggal);
CREATE INDEX IF NOT EXISTS idx_nilai_harian_sesi_kelas
  ON nilai_harian_sesi(kelas_id, mapel_id, tanggal);

-- ============================================================================
-- 3. EHB JADWAL (copy-aside rebuild agar mapel_id nullable + kitab_id)
-- ============================================================================
CREATE TABLE _tmp_ehb_jadwal_0207 AS
SELECT
  j.id,
  j.ehb_event_id,
  j.tanggal,
  j.sesi_id,
  j.kelas_id,
  COALESCE(
    (
      SELECT gka.kitab_id
      FROM ehb_event e
      JOIN guru_kitab_assignment gka
        ON gka.kelas_id = j.kelas_id
       AND gka.tahun_ajaran_id = e.tahun_ajaran_id
       AND gka.is_active = 1
      JOIN kitab kt ON kt.id = gka.kitab_id AND kt.mapel_id = j.mapel_id
      WHERE e.id = j.ehb_event_id
      ORDER BY kt.id ASC
      LIMIT 1
    ),
    (
      SELECT kt.id
      FROM ehb_event e
      JOIN kelas k ON k.id = j.kelas_id
      JOIN kitab kt
        ON kt.marhalah_id = k.marhalah_id
       AND kt.tahun_ajaran_id = e.tahun_ajaran_id
       AND kt.mapel_id = j.mapel_id
      WHERE e.id = j.ehb_event_id
      ORDER BY kt.id ASC
      LIMIT 1
    )
  ) AS kitab_id,
  j.mapel_id,
  j.created_at
FROM ehb_jadwal j;

CREATE TABLE ehb_jadwal_new (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ehb_event_id  INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
  tanggal       TEXT NOT NULL,
  sesi_id       INTEGER NOT NULL REFERENCES ehb_sesi(id),
  kelas_id      TEXT NOT NULL REFERENCES kelas(id),
  kitab_id      INTEGER REFERENCES kitab(id),
  mapel_id      INTEGER REFERENCES mapel(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(ehb_event_id, tanggal, sesi_id, kelas_id)
);

DROP TABLE ehb_jadwal;
ALTER TABLE ehb_jadwal_new RENAME TO ehb_jadwal;

INSERT INTO ehb_jadwal (
  id, ehb_event_id, tanggal, sesi_id, kelas_id, kitab_id, mapel_id, created_at
)
SELECT
  id, ehb_event_id, tanggal, sesi_id, kelas_id, kitab_id, mapel_id, created_at
FROM _tmp_ehb_jadwal_0207;

INSERT INTO _migration_0207_rowcheck (name, ok)
SELECT 'ehb_jadwal',
       CASE WHEN (SELECT COUNT(*) FROM ehb_jadwal) = (SELECT COUNT(*) FROM _tmp_ehb_jadwal_0207) THEN 1 ELSE 0 END;

DROP TABLE _tmp_ehb_jadwal_0207;

CREATE INDEX IF NOT EXISTS idx_ehb_jadwal_event
  ON ehb_jadwal(ehb_event_id);
CREATE INDEX IF NOT EXISTS idx_ehb_jadwal_tanggal
  ON ehb_jadwal(tanggal, sesi_id);
CREATE INDEX IF NOT EXISTS idx_ehb_jadwal_kelas
  ON ehb_jadwal(kelas_id);
CREATE INDEX IF NOT EXISTS idx_ehb_jadwal_kitab
  ON ehb_jadwal(ehb_event_id, kitab_id);

-- ============================================================================
-- 4. EHB PEMBUAT SOAL SCOPE (copy-aside rebuild: UNIQUE per kitab_id)
-- ============================================================================
CREATE TABLE _tmp_ehb_pembuat_soal_scope_0207 AS
SELECT
  ps.id,
  ps.ehb_event_id,
  ps.scope_type,
  ps.scope_id,
  ps.scope_nama,
  ps.marhalah_id,
  ps.kelas_id,
  COALESCE(
    (
      SELECT j.kitab_id
      FROM ehb_jadwal j
      JOIN kelas k ON k.id = j.kelas_id
      JOIN kitab kt ON kt.id = j.kitab_id AND kt.mapel_id = ps.mapel_id
      WHERE j.ehb_event_id = ps.ehb_event_id
        AND j.kitab_id IS NOT NULL
        AND (
          (ps.scope_type = 'kelas' AND j.kelas_id = COALESCE(ps.kelas_id, ps.scope_id))
          OR (ps.scope_type = 'marhalah' AND k.marhalah_id = COALESCE(ps.marhalah_id, CAST(ps.scope_id AS INTEGER)))
        )
      ORDER BY j.kitab_id ASC
      LIMIT 1
    ),
    (
      SELECT kt.id
      FROM ehb_event e
      JOIN kitab kt
        ON kt.tahun_ajaran_id = e.tahun_ajaran_id
       AND kt.marhalah_id = COALESCE(ps.marhalah_id, CAST(ps.scope_id AS INTEGER))
       AND kt.mapel_id = ps.mapel_id
      WHERE e.id = ps.ehb_event_id
      ORDER BY kt.id ASC
      LIMIT 1
    )
  ) AS kitab_id,
  ps.mapel_id,
  ps.guru_id,
  ps.nama_guru,
  ps.created_at,
  ps.updated_at
FROM ehb_pembuat_soal_scope ps;

CREATE TABLE ehb_pembuat_soal_scope_new (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  ehb_event_id   INTEGER NOT NULL REFERENCES ehb_event(id) ON DELETE CASCADE,
  scope_type     TEXT NOT NULL,
  scope_id       TEXT NOT NULL,
  scope_nama     TEXT NOT NULL,
  marhalah_id    INTEGER REFERENCES marhalah(id),
  kelas_id       TEXT REFERENCES kelas(id),
  kitab_id       INTEGER REFERENCES kitab(id),
  mapel_id       INTEGER REFERENCES mapel(id),
  guru_id        INTEGER REFERENCES data_guru(id),
  nama_guru      TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT
);

DROP TABLE ehb_pembuat_soal_scope;
ALTER TABLE ehb_pembuat_soal_scope_new RENAME TO ehb_pembuat_soal_scope;

INSERT INTO ehb_pembuat_soal_scope (
  id, ehb_event_id, scope_type, scope_id, scope_nama,
  marhalah_id, kelas_id, kitab_id, mapel_id, guru_id, nama_guru, created_at, updated_at
)
SELECT
  id, ehb_event_id, scope_type, scope_id, scope_nama,
  marhalah_id, kelas_id, kitab_id, mapel_id, guru_id, nama_guru, created_at, updated_at
FROM _tmp_ehb_pembuat_soal_scope_0207;

INSERT INTO _migration_0207_rowcheck (name, ok)
SELECT 'ehb_pembuat_soal_scope',
       CASE WHEN (SELECT COUNT(*) FROM ehb_pembuat_soal_scope) = (SELECT COUNT(*) FROM _tmp_ehb_pembuat_soal_scope_0207) THEN 1 ELSE 0 END;

DROP TABLE _tmp_ehb_pembuat_soal_scope_0207;

CREATE INDEX IF NOT EXISTS idx_ehb_pembuat_soal_scope_event
  ON ehb_pembuat_soal_scope(ehb_event_id, scope_type, guru_id);

CREATE UNIQUE INDEX IF NOT EXISTS uq_ehb_pembuat_soal_scope_kitab
  ON ehb_pembuat_soal_scope(ehb_event_id, scope_type, scope_id, kitab_id)
  WHERE kitab_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ehb_pembuat_soal_scope_legacy
  ON ehb_pembuat_soal_scope(ehb_event_id, scope_type, scope_id, mapel_id)
  WHERE kitab_id IS NULL AND mapel_id IS NOT NULL;

-- ============================================================================
-- 5. EHB HONOR MANUAL (additive ALTER TABLE + backfill)
-- ============================================================================
ALTER TABLE ehb_honor_manual ADD COLUMN kitab_id INTEGER REFERENCES kitab(id);
ALTER TABLE ehb_honor_manual ADD COLUMN kitab_nama TEXT;

UPDATE ehb_honor_manual
SET kitab_id = (
      SELECT j.kitab_id
      FROM ehb_jadwal j
      JOIN kitab kt ON kt.id = j.kitab_id AND kt.mapel_id = ehb_honor_manual.mapel_id
      WHERE j.ehb_event_id = ehb_honor_manual.ehb_event_id
        AND j.kitab_id IS NOT NULL
      ORDER BY j.kitab_id ASC
      LIMIT 1
    ),
    kitab_nama = COALESCE(
      (
        SELECT kt.nama_kitab
        FROM ehb_jadwal j
        JOIN kitab kt ON kt.id = j.kitab_id AND kt.mapel_id = ehb_honor_manual.mapel_id
        WHERE j.ehb_event_id = ehb_honor_manual.ehb_event_id
          AND j.kitab_id IS NOT NULL
        ORDER BY j.kitab_id ASC
        LIMIT 1
      ),
      mapel_nama
    )
WHERE kitab_id IS NULL AND mapel_id IS NOT NULL;

DROP TABLE _migration_0207_rowcheck;
