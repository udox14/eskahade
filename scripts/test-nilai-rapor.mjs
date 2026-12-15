import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const XLSXStyleModule = require('xlsx-js-style')
const XLSX = XLSXStyleModule.default ?? XLSXStyleModule

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(__dirname, '..')

function compileTs(relPath, stubs = {}, globals = {}) {
  const fullPath = path.join(root, relPath)
  const source = ts.transpileModule(fs.readFileSync(fullPath, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText

  const mod = { exports: {} }
  vm.runInNewContext(
    source,
    {
      module: mod,
      exports: mod.exports,
      console,
      crypto: globalThis.crypto,
      setTimeout,
      clearTimeout,
      URL,
      Blob,
      require(name) {
        if (name in stubs) return stubs[name]
        throw new Error(`Missing stub for "${name}" when loading ${relPath}`)
      },
      ...globals,
    },
    { filename: fullPath }
  )
  return mod.exports
}

const kepribadian = compileTs('lib/akademik/kepribadian.ts')
const legerUtils = compileTs('lib/akademik/leger-utils.ts', {
  './kepribadian': kepribadian,
})
const legerExport = compileTs('app/dashboard/akademik/leger/_leger-export.ts', {
  '@/lib/akademik/kepribadian': kepribadian,
  '@/lib/akademik/leger-utils': legerUtils,
  'xlsx-js-style': XLSXStyleModule,
})

// ── 1. Unit Tests: Perhitungan Rata-rata & Sanitasi Input ──
{
  const kitabs10 = Array.from({ length: 10 }, (_, i) => ({ id: String(i + 1) }))
  // Santri A: hanya punya 1 nilai 90 dari 10 kitab -> rata-rata harus 9 (bukan 90!)
  const resA = legerUtils.hitungRingkasanSiswa({ '1': 90, '999': 100 }, kitabs10)
  assert.equal(resA.jumlah, 90, 'Harus mengabaikan kitab di luar assignment (999)')
  assert.equal(resA.rata, 9, 'Pembagi rata-rata wajib total seluruh kitab kelas (10), bukan 1')

  // Santri B: 10 nilai rata-rata 80 -> harus mengalahkan Santri C (1 nilai 95)
  const full80 = Object.fromEntries(kitabs10.map(k => [k.id, 80]))
  const resB = legerUtils.hitungRingkasanSiswa(full80, kitabs10)
  const resC = legerUtils.hitungRingkasanSiswa({ '1': 95 }, kitabs10)
  assert.equal(resB.jumlah, 800)
  assert.equal(resB.rata, 80)
  assert.equal(resC.rata, 9.5)
  assert.ok(resB.rata > resC.rata, 'Santri lengkap nilai 80 harus unggul atas santri 1 nilai 95')

  assert.equal(legerUtils.sanitizeDigitNilai('8a'), '8')
  assert.equal(legerUtils.sanitizeDigitNilai('125'), '100')
  assert.equal(legerUtils.sanitizeDigitNilai(''), '')
  assert.equal(legerUtils.normalizeNilaiInput(''), null)
  assert.equal(legerUtils.normalizeNilaiInput('0'), 0)
  assert.equal(legerUtils.normalizeNilaiInput('88'), 88)

const plain = val => JSON.parse(JSON.stringify(val))

  assert.deepEqual(plain(legerUtils.parseStrictNilaiCell('85,6')), { ok: true, value: 86 })
  assert.deepEqual(plain(legerUtils.parseStrictNilaiCell('')), { ok: true, value: null })
  assert.equal(legerUtils.parseStrictNilaiCell('105').ok, false)
  assert.equal(legerUtils.parseStrictNilaiCell('-5').ok, false)
  assert.equal(legerUtils.parseStrictNilaiCell('abc').ok, false)

  assert.deepEqual(plain(legerUtils.parseKepribadianCodeInput('a')), { ok: true, code: 'A' })
  assert.deepEqual(plain(legerUtils.parseKepribadianCodeInput('B - Baik')), { ok: true, code: 'B' })
  assert.deepEqual(plain(legerUtils.parseKepribadianCodeInput('')), { ok: true, code: null })
  assert.equal(legerUtils.parseKepribadianCodeInput('Z').ok, false)
}

// ── 2. Unit Tests: Excel Upsert Diff ──
{
  const kitabCols = [
    { id: '10', kitab_id: 10, mapel_id: 1, nama: 'Jurumiyah' },
    { id: '20', kitab_id: 20, mapel_id: 2, nama: 'Safinah' },
  ]
  const santriList = [
    { riwayat_id: 'rp1', nis: '00123', nama: 'Ahmad' },
    { riwayat_id: 'rp2', nis: '00456', nama: 'Budi' },
  ]
  const existingNilai = new Map([
    ['rp1:10', 80], // akan diubah jadi 90 -> update
    ['rp1:20', 85], // akan dibiarkan kosong di Excel -> skipped-empty (tetap 85!)
    ['rp2:10', 75], // tetap 75 -> unchanged
  ])
  const existingAkhlak = new Map([
    [
      'rp1',
      {
        kedisiplinan: 'B',
        ibadah: 'B',
        kesopanan: 'B',
        kebersihan: 'B',
        kemandirian: 'B',
      },
    ],
  ])
  const existingCatatan = new Map([['rp1', 'Tingkatkan hafalan']])

  const diff = legerUtils.computeExcelImportDiff({
    rows: [
      {
        NIS: '123', // leading-zero stripped match
        'NAMA SANTRI': 'Ahmad',
        JURUMIYAH: 90,
        SAFINAH: '',
        'AKHLAK/BUDI PEKERTI': 'A',
        'CATATAN WALI KELAS': 'Tingkatkan hafalan',
        'KOLOM ASING': 'x',
      },
      {
        NIS: '00456',
        'NAMA SANTRI': 'Budi',
        JURUMIYAH: 75,
        SAFINAH: 88,
        'AKHLAK/BUDI PEKERTI': 'B',
        'CATATAN WALI KELAS': 'Rajin sekali',
      },
    ],
    santriList,
    kitabCols,
    existingNilai,
    existingAkhlak,
    existingCatatan,
  })

  assert.equal(diff.errors.length, 0)
  assert.equal(diff.warnings.length, 1, 'Harus memberi peringatan kolom asing')
  assert.equal(diff.matchedSantriCount, 2)
  assert.equal(diff.updates.length, 2, 'Jurumiyah Ahmad (80->90) & Akhlak Ahmad (B->A)')
  assert.equal(diff.inserts.length, 3, 'Safinah Budi (88), Akhlak Budi (B), Catatan Budi')
  assert.equal(diff.unchangedCount, 2, 'Jurumiyah Budi (75) & Catatan Ahmad')
  assert.equal(diff.skippedEmptyCount, 1, 'Safinah Ahmad kosong harus diabaikan tanpa hapus 85')

  const badDiff = legerUtils.computeExcelImportDiff({
    rows: [
      { NIS: '00123', JURUMIYAH: 150 },
      { NIS: '00123', JURUMIYAH: 80 },
      { NIS: '99999', JURUMIYAH: 70 },
    ],
    santriList,
    kitabCols,
    existingNilai,
    existingAkhlak,
    existingCatatan,
  })
  assert.ok(badDiff.errors.some(e => e.includes('duplikat')))
  assert.ok(badDiff.errors.some(e => e.includes('tidak ditemukan')))
  assert.ok(badDiff.errors.some(e => e.includes('0–100') || e.includes('0 sampai 100')))
}

// ── 3. Unit Tests: Workbook Formatting (xlsx-js-style) ──
{
  const kelasMeta = {
    id: 'k1',
    nama_kelas: "Ibtidaiyyah 1'A",
    marhalah_nama: 'Ibtidaiyyah 1',
    tahun_ajaran_nama: '2026/2027',
    wali_kelas_nama: 'Ust. Ahmad',
  }
  const kitab = [
    { id: '10', kitab_id: 10, mapel_id: 1, nama: 'Jurumiyah' },
    { id: '20', kitab_id: 20, mapel_id: 2, nama: 'Safinah' },
  ]
  const siswa = [
    {
      id: 'rp1',
      riwayat_id: 'rp1',
      nis: '00123',
      nama: 'Ahmad',
      nilai: { '10': 90, '20': 80 },
      jumlah: 170,
      rata: 85,
      predikat: 'Jayyid Jiddan',
      rank: 1,
    },
    {
      id: 'rp2',
      riwayat_id: 'rp2',
      nis: '00456',
      nama: 'Budi',
      nilai: { '10': 70, '20': null },
      jumlah: 70,
      rata: 35,
      predikat: 'Dhoif',
      rank: 2,
    },
  ]

  const wb = legerExport.buildLegerWorkbook(XLSX, {
    kelasMeta,
    semester: 1,
    kitab,
    siswa,
    exportedAt: new Date('2026-12-15T07:00:00Z'),
  })
  const sheetName = wb.SheetNames[0]
  assert.ok(!sheetName.includes("'"), 'Nama sheet harus mengganti ASCII apostrophe')
  const ws = wb.Sheets[sheetName]
  assert.ok(ws['!ref'], 'Worksheet harus memiliki !ref eksplisit')
  assert.ok(Array.isArray(ws['!merges']) && ws['!merges'].length >= 4)
  assert.equal(ws['B7'].t, 's', 'NIS harus bertipe string agar nol di depan tidak hilang')
  assert.equal(ws['B7'].v, '00123')
  assert.equal(ws['F7'].f, 'SUM(D7:E7)', 'Kolom JUMLAH harus memakai formula SUM')
  assert.equal(ws['G7'].f, 'ROUND(F7/2,2)', 'Kolom RATA-RATA harus membagi dengan jumlah total kitab (2)')
  assert.equal(ws['E8'].v, '-', 'Nilai kosong tampil tanda -')
  assert.ok(ws['A6'].s?.fill?.fgColor?.rgb, 'Header tabel harus memiliki styling fill')

  // Round-trip write & read
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true })
  const parsedBack = XLSX.read(bytes, { type: 'array' })
  const parsedRows = XLSX.utils.sheet_to_json(parsedBack.Sheets[parsedBack.SheetNames[0]], { header: 1 })
  assert.ok(parsedRows.some(r => String(r[0]).includes('RATA-RATA KELAS')))

  // Template workbook
  const tplWb = legerExport.buildTemplateNilaiWorkbook(XLSX, {
    kelasMeta,
    semester: 1,
    kitab,
    rows: [
      {
        nis: '00123',
        nama: 'Ahmad',
        nilai: { '10': 90, '20': null },
        kepribadian: { kedisiplinan: 'A', ibadah: 'B', kesopanan: 'B', kebersihan: 'B', kemandirian: 'B' },
        catatan_wali_kelas: 'Pertahankan',
      },
    ],
  })
  assert.deepEqual(Array.from(tplWb.SheetNames), ['Template Nilai', 'Panduan Pengisian'])
  const tplJson = XLSX.utils.sheet_to_json(tplWb.Sheets['Template Nilai'], { defval: '' })
  assert.equal(tplJson[0].NIS, '00123')
  assert.equal(tplJson[0].JURUMIYAH, 90)
  assert.equal(tplJson[0].SAFINAH, '')
  assert.equal(tplJson[0]['CATATAN WALI KELAS'], 'Pertahankan')
}

// ── 4. Integration Tests: Leger & Rapor Server Actions via SQLite In-Memory ──
{
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, full_name TEXT, role TEXT);
    CREATE TABLE tahun_ajaran (id INTEGER PRIMARY KEY, nama TEXT, is_active INTEGER);
    CREATE TABLE marhalah (id INTEGER PRIMARY KEY, nama TEXT, urutan INTEGER);
    CREATE TABLE data_guru (id INTEGER PRIMARY KEY, nama_lengkap TEXT);
    CREATE TABLE mapel (id INTEGER PRIMARY KEY, nama TEXT, aktif INTEGER);
    CREATE TABLE kitab (id INTEGER PRIMARY KEY, mapel_id INTEGER, marhalah_id INTEGER, tahun_ajaran_id INTEGER, nama_kitab TEXT);
    CREATE TABLE kelas (id TEXT PRIMARY KEY, tahun_ajaran_id INTEGER, marhalah_id INTEGER, nama_kelas TEXT, wali_kelas_id TEXT);
    CREATE TABLE santri (id TEXT PRIMARY KEY, nis TEXT, nama_lengkap TEXT, nama_ayah TEXT, status_global TEXT);
    CREATE TABLE riwayat_pendidikan (id TEXT PRIMARY KEY, santri_id TEXT, kelas_id TEXT, status_riwayat TEXT, grade_lanjutan TEXT);
    CREATE TABLE guru_kitab_assignment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tahun_ajaran_id INTEGER, kelas_id TEXT, sesi TEXT, hari_index INTEGER,
      guru_id INTEGER, kitab_id INTEGER, source TEXT, is_active INTEGER,
      created_at TEXT, updated_at TEXT
    );
    CREATE TABLE nilai_akademik (
      id TEXT PRIMARY KEY, riwayat_pendidikan_id TEXT, kitab_id INTEGER, mapel_id INTEGER, semester INTEGER, nilai INTEGER
    );
    CREATE UNIQUE INDEX uq_nilai_kitab ON nilai_akademik(riwayat_pendidikan_id, kitab_id, semester) WHERE kitab_id IS NOT NULL;
    CREATE TABLE nilai_akhlak (
      id TEXT PRIMARY KEY, riwayat_pendidikan_id TEXT, semester INTEGER,
      kedisiplinan INTEGER, kebersihan INTEGER, kesopanan INTEGER, ibadah INTEGER, kemandirian INTEGER
    );
    CREATE UNIQUE INDEX uq_akhlak ON nilai_akhlak(riwayat_pendidikan_id, semester);
    CREATE TABLE ranking (
      id TEXT PRIMARY KEY, riwayat_pendidikan_id TEXT, semester INTEGER,
      jumlah_nilai REAL, rata_rata REAL, ranking_kelas INTEGER, predikat TEXT, catatan_wali_kelas TEXT, sumber TEXT
    );
    CREATE UNIQUE INDEX uq_ranking ON ranking(riwayat_pendidikan_id, semester);
    CREATE TABLE absensi_harian (
      id TEXT PRIMARY KEY, riwayat_pendidikan_id TEXT, shubuh TEXT, ashar TEXT, maghrib TEXT
    );

    INSERT INTO users VALUES ('u1', 'Ust. Wali Kelas', 'admin');
    INSERT INTO tahun_ajaran VALUES (1, '2026/2027', 1);
    INSERT INTO marhalah VALUES (1, 'Ibtidaiyyah 1', 1), (2, 'Ibtidaiyyah 2', 2);
    INSERT INTO data_guru VALUES (1, 'Ust. Pengajar');
    INSERT INTO mapel VALUES (1, 'Nahwu', 1), (2, 'Fikih', 1), (3, 'Tarikh', 1);
    -- 10 & 20 di marhalah 1 & di-assign; 30 di marhalah 1 tapi TIDAK di-assign; 40 di marhalah 2 (bocor jika ter-assign salah)
    INSERT INTO kitab VALUES
      (10, 1, 1, 1, 'Jurumiyah'),
      (20, 2, 1, 1, 'Safinah'),
      (30, 3, 1, 1, 'Tarikh Non-Assign'),
      (40, 1, 2, 1, 'Imrithi Marhalah Lain');
    INSERT INTO kelas VALUES ('k1', 1, 1, 'Ibt 1A', 'u1');
    INSERT INTO guru_kitab_assignment (tahun_ajaran_id, kelas_id, sesi, hari_index, guru_id, kitab_id, source, is_active) VALUES
      (1, 'k1', 'maghrib', NULL, 1, 10, 'manual', 1),
      (1, 'k1', 'ashar', NULL, 1, 20, 'manual', 1),
      (1, 'k1', 'shubuh', NULL, 1, 40, 'manual', 1),
      (1, 'k1', 'shubuh', NULL, 1, 30, 'manual', 0);

    INSERT INTO santri VALUES ('s1', '001', 'Ahmad', 'Ayah 1', 'aktif'), ('s2', '002', 'Budi', 'Ayah 2', 'aktif');
    INSERT INTO riwayat_pendidikan VALUES ('rp1', 's1', 'k1', 'aktif', NULL), ('rp2', 's2', 'k1', 'aktif', NULL);

    -- Nilai lama pada kitab non-assign (30), baris NULL hantu pada 20 untuk rp1, dan nilai valid:
    -- Ahmad: Jurumiyah 90 (Safinah NULL hantu)
    -- Budi: Jurumiyah 70, Safinah 80 (total 150, rata 75)
    INSERT INTO nilai_akademik VALUES
      ('n1', 'rp1', 10, 1, 1, 90),
      ('n2', 'rp1', 20, 2, 1, NULL),
      ('n3', 'rp1', 30, 3, 1, 99),
      ('n4', 'rp2', 10, 1, 1, 70),
      ('n5', 'rp2', 20, 2, 1, 80);
  `)

  const dbApi = {
    async query(sql, params = []) {
      return db.prepare(sql).all(...params)
    },
    async queryOne(sql, params = []) {
      return db.prepare(sql).get(...params) ?? null
    },
    async execute(sql, params = []) {
      db.prepare(sql).run(...params)
      return { success: true }
    },
    async batch(statements) {
      db.exec('BEGIN')
      try {
        for (const st of statements) {
          db.prepare(st.sql).run(...(st.params || []))
        }
        db.exec('COMMIT')
      } catch (err) {
        db.exec('ROLLBACK')
        throw err
      }
    },
    generateId: () => globalThis.crypto.randomUUID(),
  }

  const commonStubs = {
    '@/lib/db': dbApi,
    '@/lib/cache/master': {
      async getCachedTahunAjaranAktif() {
        return { id: 1, nama: '2026/2027', is_active: 1 }
      },
    },
    '@/lib/auth/session': {
      async getSession() {
        return { id: 'u1', role: 'admin', roles: ['admin'] }
      },
      hasAnyRole: () => true,
    },
    '@/lib/akademik/guru-access': {
      async getOwnKelasIds() {
        return null
      },
    },
    '@/lib/activity-log': {
      actorFromSession: s => ({ id: s.id }),
      async logActivity() {},
      diffWhitelistedFields: () => [],
    },
    'next/cache': {
      revalidatePath() {},
    },
    '@/lib/akademik/guru-kitab': {
      async ensureGuruKitabSchema() {},
    },
    '@/lib/akademik/kepribadian': kepribadian,
    '@/lib/akademik/leger-utils': legerUtils,
  }

  const legerActions = compileTs('app/dashboard/akademik/leger/actions.ts', commonStubs)
  const raporActions = compileTs('app/dashboard/laporan/rapor/actions.ts', commonStubs)

  // A. Strict filter kitab & rata-rata seluruh kitab
  const leger = await legerActions.getLegerData('k1', 1)
  assert.deepEqual(
    Array.from(leger.kitab.map(k => k.kitab_id)),
    [10, 20],
    'Leger hanya boleh menampilkan kitab aktif di Kitab Guru untuk marhalah kelas itu (10, 20)'
  )
  const ahmad = leger.siswa.find(s => s.riwayat_id === 'rp1')
  const budi = leger.siswa.find(s => s.riwayat_id === 'rp2')
  assert.equal(ahmad.jumlah, 90)
  assert.equal(ahmad.rata, 45, 'Ahmad hanya punya Jurumiyah 90 dari 2 kitab => rata 45 (bukan 90)')
  assert.equal(ahmad.nilai['20'], null, 'Baris nilai NULL hantu tidak boleh tampil sebagai 0')
  assert.equal(budi.jumlah, 150)
  assert.equal(budi.rata, 75)

  // B. Hitung ranking: Budi (rata 75) harus Rank 1 mengalahkan Ahmad (rata 45)
  const calcRes = await legerActions.hitungDanSimpanLeger('k1', 1)
  assert.equal(calcRes.success, true)
  const rankRows = Object.fromEntries(
    db.prepare('SELECT riwayat_pendidikan_id, ranking_kelas, rata_rata FROM ranking WHERE semester = 1').all().map(r => [r.riwayat_pendidikan_id, r])
  )
  assert.equal(rankRows.rp2.ranking_kelas, 1)
  assert.equal(rankRows.rp1.ranking_kelas, 2)

  // C. Autosave delta cells + DELETE saat dikosongkan
  await legerActions.simpanNilaiCells(1, [
    { riwayat_id: 'rp1', kitab_id: 20, nilai: 96 }, // isi nilai baru
    { riwayat_id: 'rp2', kitab_id: 10, nilai: null }, // kosongkan nilai -> DELETE row
  ])
  const nullOrDeleted = db
    .prepare("SELECT * FROM nilai_akademik WHERE riwayat_pendidikan_id = 'rp2' AND kitab_id = 10 AND semester = 1")
    .get()
  assert.equal(nullOrDeleted, undefined, 'Mengosongkan nilai harus menghapus baris di DB, bukan menyisakan NULL')
  const ahmadSafinah = db
    .prepare("SELECT nilai FROM nilai_akademik WHERE riwayat_pendidikan_id = 'rp1' AND kitab_id = 20 AND semester = 1")
    .get()
  assert.equal(ahmadSafinah.nilai, 96)

  // D. Excel template pre-filled & upsert confirmation guard
  const tpl = await legerActions.getExcelTemplateData('k1', 1)
  assert.equal(tpl.kitab.length, 2)
  const tplAhmad = tpl.rows.find(r => r.riwayat_id === 'rp1')
  assert.equal(tplAhmad.nilai['10'], 90)
  assert.equal(tplAhmad.nilai['20'], 96)

  const upsertNeedsConfirm = await legerActions.simpanNilaiExcelUpsert(
    'k1',
    1,
    [{ NIS: '001', JURUMIYAH: 95, SAFINAH: '' }],
    { allowUpdate: false }
  )
  assert.equal(upsertNeedsConfirm.needsConfirmation, true, 'Nilai berubah wajib meminta konfirmasi dahulu')
  assert.equal(
    db.prepare("SELECT nilai FROM nilai_akademik WHERE riwayat_pendidikan_id = 'rp1' AND kitab_id = 10").get().nilai,
    90,
    'DB tidak boleh berubah sebelum konfirmasi'
  )

  const upsertConfirmed = await legerActions.simpanNilaiExcelUpsert(
    'k1',
    1,
    [{ NIS: '001', JURUMIYAH: 95, SAFINAH: '' }],
    { allowUpdate: true }
  )
  assert.equal(upsertConfirmed.success, true)
  assert.equal(upsertConfirmed.updated, 1)
  assert.equal(upsertConfirmed.skippedEmpty, 1)
  assert.equal(
    db.prepare("SELECT nilai FROM nilai_akademik WHERE riwayat_pendidikan_id = 'rp1' AND kitab_id = 10").get().nilai,
    95
  )
  assert.equal(
    db.prepare("SELECT nilai FROM nilai_akademik WHERE riwayat_pendidikan_id = 'rp1' AND kitab_id = 20").get().nilai,
    96,
    'Sel kosong pada Excel tidak boleh menghapus nilai Safinah (96) yang sudah ada'
  )

  // E. Alignment Cetak Rapor
  const daftarRapor = await raporActions.getDaftarCetakRapor('k1', 1)
  assert.deepEqual(
    Array.from(daftarRapor.kitab.map(k => k.kitab_id)).sort((a, b) => a - b),
    [10, 20],
    'Cetak Rapor juga hanya boleh memakai kitab aktif dari Kitab Guru'
  )
  const daftarBudi = daftarRapor.siswa.find(s => s.riwayat_id === 'rp2')
  assert.equal(daftarBudi.status_nilai.terisi, 1, 'Hanya Safinah yang terisi untuk Budi (Jurumiyah sudah dihapus)')
  assert.equal(daftarBudi.status_nilai.total, 2)

  const dataRapor = await raporActions.getDataRapor('k1', 1)
  const raporBudi = dataRapor.find(s => s.id === 'rp2')
  assert.equal(raporBudi.nilai.length, 2, 'Seluruh kitab ter-assign tampil di rapor')
  const jurumiyahRow = raporBudi.nilai.find(n => n.kitab === 'Jurumiyah')
  assert.equal(jurumiyahRow.angka, null, 'Nilai kosong harus null, bukan 0')

  const legerRapor = await raporActions.getLegerRaporData('k1', 1)
  assert.equal(legerRapor.kelasMeta.nama_kelas, 'Ibt 1A')
  assert.equal(legerRapor.kitab.length, 2)
  assert.equal(legerRapor.siswa.find(s => s.riwayat_id === 'rp2').rata, 40, 'Budi (80 / 2 kitab) = 40')

  // F. Kelas bernilai 0 tidak boleh dihitung/diranking abjad A, & santri nilai 0 mendapat rank 0
  db.exec(`
    INSERT INTO kelas VALUES ('k_kosong', 1, 1, 'Ibt 1B', 'u1');
    INSERT INTO guru_kitab_assignment (tahun_ajaran_id, kelas_id, sesi, hari_index, guru_id, kitab_id, source, is_active) VALUES
      (1, 'k_kosong', 'maghrib', NULL, 1, 10, 'manual', 1);
    INSERT INTO santri VALUES
      ('s3', '003', 'Asep', 'Ayah 3', 'aktif'),
      ('s4', '004', 'Zaki', 'Ayah 4', 'aktif');
    INSERT INTO riwayat_pendidikan VALUES
      ('rp3', 's3', 'k_kosong', 'aktif', NULL),
      ('rp4', 's4', 'k_kosong', 'aktif', NULL);
    -- Simulasikan sisa bug lama: Asep sempat terisi rank 1 dengan jumlah_nilai 0 dari guru
    INSERT INTO ranking VALUES ('rk_bogus', 'rp3', 1, 0, 0, 1, 'Dhoif', 'Catatan lama', 'guru');
  `)
  const zeroClassRes = await legerActions.hitungDanSimpanLeger('k_kosong', 1, { force: true, skipLog: true })
  assert.ok(zeroClassRes.error && zeroClassRes.error.includes('0'), 'Kelas tanpa nilai harus dilewati')
  const asepCleared = db.prepare("SELECT ranking_kelas, catatan_wali_kelas FROM ranking WHERE riwayat_pendidikan_id = 'rp3' AND semester = 1").get()
  assert.equal(asepCleared.ranking_kelas, 0, 'Sisa ranking guru bernilai 0 harus direset ke 0')
  assert.equal(asepCleared.catatan_wali_kelas, 'Catatan lama', 'Catatan wali kelas harus tetap terjaga')

  // Partial: hanya Zaki yang punya nilai -> Zaki rank 1, Asep (0) tetap rank 0
  db.exec(`INSERT INTO nilai_akademik VALUES ('nz1', 'rp4', 10, 1, 1, 80);`)
  const partialRes = await legerActions.hitungDanSimpanLeger('k_kosong', 1, { force: true, skipLog: true })
  assert.equal(partialRes.success, true)
  assert.equal(partialRes.count, 1)
  assert.equal(db.prepare("SELECT ranking_kelas FROM ranking WHERE riwayat_pendidikan_id = 'rp4' AND semester = 1").get().ranking_kelas, 1)
  assert.equal(db.prepare("SELECT ranking_kelas FROM ranking WHERE riwayat_pendidikan_id = 'rp3' AND semester = 1").get().ranking_kelas, 0)
}

console.log('PASS: test-nilai-rapor (utils, excel diff, xlsx-js-style formatting, leger & rapor SQL invariants)')
