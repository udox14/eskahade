/* eslint-disable @typescript-eslint/no-require-imports */
// Regression test for 0207_kitab_primary_migration.sql under PRAGMA foreign_keys = ON.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')

const root = path.resolve(__dirname, '..')
const db = new DatabaseSync(':memory:')

function execFile(rel) {
  db.exec(fs.readFileSync(path.join(root, rel), 'utf8'))
}

try {
  db.exec('PRAGMA foreign_keys = ON;')
  for (const mig of [
    'migrations/0001_schema.sql',
    'migrations/0002_fix_constraints.sql',
    'migrations/0004_kitab_tahun_ajaran.sql',
    'migrations/0011_fitur_akses.sql',
    'migrations/0016_bottomnav.sql',
    'migrations/0024_ehb_module.sql',
    'migrations/0032_ehb_keuangan.sql',
    'migrations/0076_guru_nilai_harian_hafalan.sql',
    'migrations/0083_guru_kitab_assignment.sql',
    'migrations/0088_rapor_kitab_pilihan.sql',
  ]) execFile(mig)

  // Seed baseline data
  db.exec(`
    INSERT INTO users (id, email, password_hash, role) VALUES ('u1', 'a@b.c', 'h', 'admin');
    INSERT INTO tahun_ajaran (id, nama, is_active) VALUES (1, '2026/2027', 1);
    INSERT INTO marhalah (id, nama, urutan) VALUES (1, 'Ibtidaiyyah 1', 1), (2, 'Mutawassithah', 2);
    INSERT INTO data_guru (id, nama_lengkap) VALUES (1, 'Ust. Ahmad'), (2, 'Ust. Budi');
    INSERT INTO mapel (id, nama, aktif) VALUES (1, 'Nahwu', 1), (2, 'Fikih', 1), (3, 'Tarikh', 1);
    INSERT INTO kitab (id, mapel_id, marhalah_id, tahun_ajaran_id, nama_kitab) VALUES
      (10, 1, 1, 1, 'Jurumiyah'),
      (11, 1, 1, 1, 'Imrithi'),
      (20, 2, 1, 1, 'Safinatun Najah'),
      (30, 1, 2, 1, 'Alfiyah');
    -- Mapel 3 (Tarikh) sengaja tidak punya kitab di marhalah 1 (uji fallback historis).
    INSERT INTO kelas (id, tahun_ajaran_id, marhalah_id, nama_kelas, jenis_kelamin) VALUES
      ('k1', 1, 1, 'Ibt 1A', 'L'),
      ('k2', 1, 2, 'Mtw A', 'L');
    INSERT INTO santri (id, nis, nama_lengkap, jenis_kelamin) VALUES ('s1', '001', 'Santri Satu', 'L');
    INSERT INTO riwayat_pendidikan (id, santri_id, kelas_id, status_riwayat) VALUES ('rp1', 's1', 'k1', 'aktif');

    -- Priority 1: rapor_kitab_pilihan memilih Imrithi (11) untuk Nahwu (1) di k1
    INSERT INTO rapor_kitab_pilihan (kelas_id, mapel_id, kitab_id) VALUES ('k1', 1, 11);
    -- Priority 2: guru_kitab_assignment untuk Fikih (20) di k1
    INSERT INTO guru_kitab_assignment (tahun_ajaran_id, kelas_id, sesi, guru_id, kitab_id, is_active) VALUES
      (1, 'k1', 'ashar', 1, 20, 1),
      (1, 'k2', 'maghrib', 2, 30, 1);

    -- Nilai akademik historis (berbasis mapel_id)
    INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, mapel_id, nilai, semester) VALUES
      ('na1', 'rp1', 1, 85, 1),
      ('na2', 'rp1', 2, 90, 1),
      ('na3', 'rp1', 3, 75, 1);

    -- Nilai harian historis + child detail
    INSERT INTO nilai_harian_sesi (id, kelas_id, mapel_id, guru_id, tahun_ajaran_id, tanggal, nama_sesi, kkm) VALUES
      ('nhs1', 'k1', 2, 1, 1, '2026-10-01', 'UH 1', 70),
      ('nhs2', 'k1', 3, 1, 1, '2026-10-02', 'UH Tarikh Lama', 70);
    INSERT INTO nilai_harian_detail (id, sesi_id, riwayat_pendidikan_id, nilai) VALUES
      ('nhd1', 'nhs1', 'rp1', 88),
      ('nhd2', 'nhs2', 'rp1', 77);

    -- EHB historis
    INSERT INTO ehb_event (id, tahun_ajaran_id, semester, nama, is_active) VALUES (1, 1, 1, 'EHB Ganjil', 1);
    INSERT INTO ehb_sesi (id, ehb_event_id, nomor_sesi, label, jam_group) VALUES (1, 1, 1, 'Shubuh', 'Jam 1');
    INSERT INTO ehb_jadwal (id, ehb_event_id, tanggal, sesi_id, kelas_id, mapel_id) VALUES
      (1, 1, '2026-11-01', 1, 'k1', 2),
      (2, 1, '2026-11-02', 1, 'k1', 3);
    INSERT INTO ehb_pembuat_soal_scope (ehb_event_id, scope_type, scope_id, scope_nama, marhalah_id, kelas_id, mapel_id, guru_id, nama_guru) VALUES
      (1, 'marhalah', '1', 'Ibtidaiyyah 1', 1, NULL, 2, 1, 'Ust. Ahmad'),
      (1, 'marhalah', '1', 'Ibtidaiyyah 1', 1, NULL, 3, 2, 'Ust. Budi');
    INSERT INTO ehb_honor_manual (ehb_event_id, jenis, guru_id, nama, mapel_id, mapel_nama, qty) VALUES
      (1, 'pembuatan_soal', 1, 'Ust. Ahmad', 2, 'Fikih', 1);
  `)

  // Run migration 0207 inside a transaction (same behavior as Cloudflare D1)
  db.exec('BEGIN;')
  execFile('migrations/0207_kitab_primary_migration.sql')
  db.exec('COMMIT;')

  // Verify foreign key integrity
  const fkErrors = db.prepare('PRAGMA foreign_key_check').all()
  assert.deepEqual(fkErrors, [], 'Foreign key check must pass with zero violations')

  // 1. Verify nilai_akademik backfill & priorities
  const naRows = Object.fromEntries(
    db.prepare('SELECT id, kitab_id, mapel_id, nilai FROM nilai_akademik').all().map(r => [r.id, r])
  )
  assert.equal(naRows.na1.kitab_id, 11, 'Priority 1: rapor_kitab_pilihan must win (Imrithi=11)')
  assert.equal(naRows.na2.kitab_id, 20, 'Priority 2: guru_kitab_assignment must resolve Fikih=20')
  assert.equal(naRows.na3.kitab_id, null, 'Legacy mapel without kitab must remain NULL kitab_id')
  assert.equal(naRows.na3.mapel_id, 3, 'Legacy mapel_id must be preserved')

  // Verify 2 kitab sharing same mapel_id (10 & 11 both Nahwu) can coexist in nilai_akademik!
  db.prepare(`
    INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, kitab_id, mapel_id, nilai, semester)
    VALUES ('na1b', 'rp1', 10, 1, 92, 1)
    ON CONFLICT(riwayat_pendidikan_id, kitab_id, semester) WHERE kitab_id IS NOT NULL
    DO UPDATE SET nilai = excluded.nilai
  `).run()
  // Upsert existing kitab_id=10 updates cleanly
  db.prepare(`
    INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, kitab_id, mapel_id, nilai, semester)
    VALUES ('na1b-dup', 'rp1', 10, 1, 95, 1)
    ON CONFLICT(riwayat_pendidikan_id, kitab_id, semester) WHERE kitab_id IS NOT NULL
    DO UPDATE SET nilai = excluded.nilai
  `).run()
  assert.equal(
    db.prepare("SELECT nilai FROM nilai_akademik WHERE riwayat_pendidikan_id='rp1' AND kitab_id=10 AND semester=1").get().nilai,
    95
  )
  // Verify kitab without mapel_id (NULL) can be inserted cleanly
  db.prepare("INSERT INTO kitab (id, mapel_id, marhalah_id, tahun_ajaran_id, nama_kitab) VALUES (40, NULL, 1, 1, 'Kitab Tanpa Label')").run()
  db.prepare("INSERT INTO nilai_akademik (id, riwayat_pendidikan_id, kitab_id, mapel_id, nilai, semester) VALUES ('na4', 'rp1', 40, NULL, 80, 1)").run()

  // 2. Verify nilai_harian_sesi rebuild & child retention
  const nhs1 = db.prepare("SELECT kitab_id, mapel_id FROM nilai_harian_sesi WHERE id='nhs1'").get()
  const nhs2 = db.prepare("SELECT kitab_id, mapel_id FROM nilai_harian_sesi WHERE id='nhs2'").get()
  assert.equal(nhs1.kitab_id, 20)
  assert.equal(nhs2.kitab_id, null)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM nilai_harian_detail').get().n, 2)
  // Insert new nilai_harian_sesi with mapel_id NULL
  db.prepare("INSERT INTO nilai_harian_sesi (id, kelas_id, kitab_id, mapel_id, tanggal, nama_sesi, kkm) VALUES ('nhs3', 'k1', 40, NULL, '2026-10-03', 'UH Tanpa Label', 70)").run()

  // 3. Verify ehb_jadwal rebuild & backfill
  const ej1 = db.prepare('SELECT kitab_id, mapel_id FROM ehb_jadwal WHERE id=1').get()
  const ej2 = db.prepare('SELECT kitab_id, mapel_id FROM ehb_jadwal WHERE id=2').get()
  assert.equal(ej1.kitab_id, 20)
  assert.equal(ej2.kitab_id, null)
  // Insert new ehb_jadwal with mapel_id NULL
  db.prepare("INSERT INTO ehb_jadwal (ehb_event_id, tanggal, sesi_id, kelas_id, kitab_id, mapel_id) VALUES (1, '2026-11-03', 1, 'k1', 40, NULL)").run()

  // 4. Verify ehb_pembuat_soal_scope rebuild & multi-kitab same mapel_id
  const psRows = db.prepare('SELECT kitab_id, mapel_id, guru_id FROM ehb_pembuat_soal_scope ORDER BY id').all()
  assert.equal(psRows[0].kitab_id, 20)
  assert.equal(psRows[1].kitab_id, null)
  // Insert 2 kitab with same mapel_id=1 on same marhalah scope
  db.prepare("INSERT INTO ehb_pembuat_soal_scope (ehb_event_id, scope_type, scope_id, scope_nama, marhalah_id, kitab_id, mapel_id, guru_id, nama_guru) VALUES (1, 'marhalah', '1', 'Ibtidaiyyah 1', 1, 10, 1, 1, 'Ust. Ahmad')").run()
  db.prepare("INSERT INTO ehb_pembuat_soal_scope (ehb_event_id, scope_type, scope_id, scope_nama, marhalah_id, kitab_id, mapel_id, guru_id, nama_guru) VALUES (1, 'marhalah', '1', 'Ibtidaiyyah 1', 1, 11, 1, 2, 'Ust. Budi')").run()

  // 5. Verify ehb_honor_manual backfill
  const hm = db.prepare('SELECT kitab_id, kitab_nama FROM ehb_honor_manual LIMIT 1').get()
  assert.equal(hm.kitab_id, 20)
  assert.equal(hm.kitab_nama, 'Safinatun Najah')

  console.log('PASS: 0207_kitab_primary_migration verified (backfill, multi-kitab, NULL mapel_id, FK integrity)')
} finally {
  db.close()
}
