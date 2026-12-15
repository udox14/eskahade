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
const plain = val => JSON.parse(JSON.stringify(val))

function compileTs(relPath, stubs = {}) {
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
    },
    { filename: fullPath }
  )
  return mod.exports
}

const rankingUtils = compileTs('lib/akademik/ranking-utils.ts')
const kepribadian = compileTs('lib/akademik/kepribadian.ts')
const legerUtils = compileTs('lib/akademik/leger-utils.ts', {
  './kepribadian': kepribadian,
})
const rankingExport = compileTs('app/dashboard/akademik/ranking/_ranking-export.ts', {
  '@/lib/akademik/ranking-utils': rankingUtils,
  'xlsx-js-style': XLSXStyleModule,
})

// ── 1. Unit Tests: ranking-utils parsing, formatting, & import diff ──
{
  assert.deepEqual(plain(rankingUtils.parseOptionalNumber('')), { ok: true, value: null })
  assert.deepEqual(plain(rankingUtils.parseOptionalNumber(null)), { ok: true, value: null })
  assert.deepEqual(plain(rankingUtils.parseOptionalNumber('0')), { ok: true, value: 0 })
  assert.deepEqual(plain(rankingUtils.parseOptionalNumber('85,5')), { ok: true, value: 85.5 })
  assert.equal(rankingUtils.parseOptionalNumber('-2').ok, false)
  assert.equal(rankingUtils.parseOptionalNumber('abc').ok, false)

  assert.equal(rankingUtils.formatAsramaKamar('Al-Ghazali', '04'), 'Al-Ghazali/ 04')
  assert.equal(rankingUtils.formatAsramaKamar('Al-Ghazali', ''), 'Al-Ghazali')
  assert.equal(rankingUtils.formatAsramaKamar('', ''), '')
  assert.equal(rankingUtils.formatRataDisplay(85.5), '85.50')
  assert.equal(rankingUtils.formatRataDisplay(null), '')

  const kelasList = [{ kelas_id: 'k1', kelas_nama: 'Ibt 1A' }]
  const santriList = [
    { id: 's1', rp_id: 'rp1', kelas_id: 'k1', kelas_nama: 'Ibt 1A', nama: 'Ahmad', nis: '00123', asrama: 'A', kamar: '1' },
    { id: 's2', rp_id: 'rp2', kelas_id: 'k1', kelas_nama: 'Ibt 1A', nama: 'Ahmad', nis: '00124', asrama: 'B', kamar: '2' },
    { id: 's3', rp_id: 'rp3', kelas_id: 'k1', kelas_nama: 'Ibt 1A', nama: 'Budi', nis: '00456', asrama: 'C', kamar: '3' },
  ]
  const existingSlots = new Map([
    ['k1:1', { riwayat_id: 'rp1', nama: 'Ahmad', nis: '00123' }],
  ])

  // Ambiguous name without NIS must fail loudly instead of picking first match
  const ambDiff = rankingUtils.computeKejuaraanImportDiff({
    items: [
      { baris: 2, sheet: 'Juara 1', kelas_nama: 'Ibt 1A', ranking_kelas: 1, santri_nama: 'Ahmad', nis: '' },
    ],
    kelasList,
    santriList,
    existingSlots,
  })
  assert.equal(ambDiff.errors.length, 1)
  assert.ok(ambDiff.errors[0].includes('NIS'))

  // Exact NIS (with leading-zero fallback), unchanged + insert + blank skip
  const okDiff = rankingUtils.computeKejuaraanImportDiff({
    items: [
      { baris: 2, sheet: 'Juara 1', kelas_nama: 'Ibt 1A', ranking_kelas: 1, santri_nama: 'Ahmad', nis: '123' },
      { baris: 2, sheet: 'Juara 2', kelas_nama: 'Ibt 1A', ranking_kelas: 2, santri_nama: 'Budi', nis: '00456' },
      { baris: 2, sheet: 'Juara 3', kelas_nama: 'Ibt 1A', ranking_kelas: 3, santri_nama: '', nis: '' },
    ],
    kelasList,
    santriList,
    existingSlots,
  })
  assert.equal(okDiff.errors.length, 0)
  assert.equal(okDiff.unchangedCount, 1)
  assert.equal(okDiff.inserts.length, 1)
  assert.equal(okDiff.inserts[0].new_riwayat_id, 'rp3')
  assert.equal(okDiff.skippedEmptyCount, 1)

  // Duplicate student across ranks in file must fail
  const dupStudentDiff = rankingUtils.computeKejuaraanImportDiff({
    items: [
      { baris: 2, sheet: 'Juara 1', kelas_nama: 'Ibt 1A', ranking_kelas: 1, santri_nama: 'Budi', nis: '00456' },
      { baris: 2, sheet: 'Juara 2', kelas_nama: 'Ibt 1A', ranking_kelas: 2, santri_nama: 'Budi', nis: '00456' },
    ],
    kelasList,
    santriList,
    existingSlots,
  })
  assert.equal(dupStudentDiff.errors.length, 1)
}

// ── 2. Workbook Exports: Mail Merge 3-Sheet & Lampiran SK ──
{
  const rows = [
    {
      rank: 1,
      sumber: 'sekpen',
      riwayat_pendidikan_id: 'rp1',
      kelas_id: 'k1',
      kelas_nama: 'Ibt 1A',
      tahun_ajaran_id: 2,
      tahun_ajaran: '2026/2027',
      marhalah_nama: 'Ibt 1',
      marhalah_urutan: 1,
      wali_kelas: 'Ust. Ahmad',
      santri_nama: 'Zaid',
      nis: '00101',
      asrama: 'Al-Ghazali',
      kamar: '01',
      jumlah: 920,
      rata: 92,
    },
    {
      rank: 2,
      sumber: 'guru',
      riwayat_pendidikan_id: 'rp2',
      kelas_id: 'k1',
      kelas_nama: 'Ibt 1A',
      tahun_ajaran_id: 2,
      tahun_ajaran: '2026/2027',
      marhalah_nama: 'Ibt 1',
      marhalah_urutan: 1,
      wali_kelas: 'Ust. Ahmad',
      santri_nama: 'Umar',
      nis: '00102',
      asrama: 'Al-Ghazali',
      kamar: '02',
      jumlah: 880,
      rata: 88,
    },
    {
      rank: 3,
      sumber: null,
      riwayat_pendidikan_id: null,
      kelas_id: 'k1',
      kelas_nama: 'Ibt 1A',
      tahun_ajaran_id: 2,
      tahun_ajaran: '2026/2027',
      marhalah_nama: 'Ibt 1',
      marhalah_urutan: 1,
      wali_kelas: 'Ust. Ahmad',
      santri_nama: '',
      nis: '',
      asrama: '',
      kamar: '',
      jumlah: null,
      rata: null,
    },
  ]

  const mmWb = rankingExport.buildMailMergeKejuaraanWorkbook(XLSX, {
    semester: 1,
    tahunAjaranNama: '2026/2027',
    rows,
  })
  assert.deepEqual(Array.from(mmWb.SheetNames), ['Juara 1', 'Juara 2', 'Juara 3'])
  assert.equal(mmWb.Sheets['Juara 1'].D2.v, '001')
  assert.equal(mmWb.Sheets['Juara 1'].D2.t, 's')
  assert.equal(mmWb.Sheets['Juara 1'].E2.v, '00101')
  assert.equal(mmWb.Sheets['Juara 1'].E2.t, 's')
  assert.equal(mmWb.Sheets['Juara 2'].D2.v, '002', 'Nomor urut mail merge harus nyambung lintas sheet')

  // Round-trip Mail Merge Excel -> computeKejuaraanImportDiff
  const mmBytes = XLSX.write(mmWb, { bookType: 'xlsx', type: 'array', cellStyles: true })
  const mmParsed = XLSX.read(mmBytes, { type: 'array' })
  const mmItems = []
  for (const sheet of mmParsed.SheetNames) {
    const json = XLSX.utils.sheet_to_json(mmParsed.Sheets[sheet], { defval: '' })
    json.forEach((rawRow, idx) => {
      mmItems.push({
        baris: idx + 2,
        sheet,
        kelas_nama: String(rawRow.Kelas ?? ''),
        ranking_kelas: Number(rawRow.Ranking),
        santri_nama: String(rawRow['Nama Santri'] ?? ''),
        nis: String(rawRow.NIS ?? ''),
      })
    })
  }
  const mmDiff = rankingUtils.computeKejuaraanImportDiff({
    items: mmItems,
    kelasList: [{ kelas_id: 'k1', kelas_nama: 'Ibt 1A' }],
    santriList: [
      { id: 's1', rp_id: 'rp1', kelas_id: 'k1', kelas_nama: 'Ibt 1A', nama: 'Zaid', nis: '00101', asrama: 'Al-Ghazali', kamar: '01' },
      { id: 's2', rp_id: 'rp2', kelas_id: 'k1', kelas_nama: 'Ibt 1A', nama: 'Umar', nis: '00102', asrama: 'Al-Ghazali', kamar: '02' },
    ],
    existingSlots: new Map([
      ['k1:1', { riwayat_id: 'rp1', nama: 'Zaid', nis: '00101' }],
      ['k1:2', { riwayat_id: 'rp2', nama: 'Umar', nis: '00102' }],
    ]),
  })
  assert.equal(mmDiff.errors.length, 0)
  assert.equal(mmDiff.unchangedCount, 2)

  const skWb = rankingExport.buildLampiranSkWorkbook(XLSX, {
    semester: 1,
    tahunAjaranNama: '2026/2027',
    rows,
    orientation: 'portrait',
    exportedAt: new Date('2026-12-15T07:00:00Z'),
  })
  assert.deepEqual(Array.from(skWb.SheetNames), ['Lampiran SK'])
  const skWs = skWb.Sheets['Lampiran SK']
  assert.ok(skWs['!ref'])
  assert.ok(Array.isArray(skWs['!merges']) && skWs['!merges'].length >= 6)
  assert.equal(skWs['!pageSetup'].orientation, 'portrait')
  assert.equal(skWs.H6.z, '0.00')
}

// ── 3. Integration Tests: actions.ts via In-Memory SQLite ──
async function runDbIntegrationTests() {
  const db = new DatabaseSync(':memory:')
  db.exec(`
    CREATE TABLE users (id TEXT PRIMARY KEY, full_name TEXT, role TEXT);
    CREATE TABLE tahun_ajaran (id INTEGER PRIMARY KEY, nama TEXT, is_active INTEGER);
    CREATE TABLE marhalah (id INTEGER PRIMARY KEY, nama TEXT, urutan INTEGER);
    CREATE TABLE kelas (id TEXT PRIMARY KEY, tahun_ajaran_id INTEGER, marhalah_id INTEGER, nama_kelas TEXT, wali_kelas_id TEXT);
    CREATE TABLE santri (id TEXT PRIMARY KEY, nis TEXT, nama_lengkap TEXT, asrama TEXT, kamar TEXT, status_global TEXT);
    CREATE TABLE riwayat_pendidikan (id TEXT PRIMARY KEY, santri_id TEXT, kelas_id TEXT, status_riwayat TEXT);
    CREATE TABLE ranking (
      id TEXT PRIMARY KEY,
      riwayat_pendidikan_id TEXT,
      semester INTEGER,
      jumlah_nilai REAL,
      rata_rata REAL,
      ranking_kelas INTEGER,
      predikat TEXT,
      catatan_wali_kelas TEXT,
      sumber TEXT DEFAULT 'guru',
      created_at TEXT DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX uq_ranking ON ranking(riwayat_pendidikan_id, semester);

    INSERT INTO users VALUES ('u1', 'Ust. Wali 1', 'wali_kelas');
    INSERT INTO tahun_ajaran VALUES (1, '2025/2026', 0), (2, '2026/2027', 1);
    INSERT INTO marhalah VALUES (1, 'Ibtidaiyyah 1', 1), (2, 'Mutaqaddimah', 99);
    INSERT INTO kelas VALUES
      ('k_old', 1, 1, 'Ibt 1A', 'u1'),
      ('k2_1', 2, 1, 'Ibt 1A', 'u1'),
      ('k2_2', 2, 1, 'Ibt 1B', 'u1'),
      ('k_mut', 2, 2, 'Mutaqaddimah', 'u1');

    INSERT INTO santri VALUES
      ('s_old', '9001', 'Santri TA Lama', 'A', '1', 'aktif'),
      ('s_ahmad', '00101', 'Ahmad', 'Al-Ghazali', '01', 'aktif'),
      ('s_budi', '00102', 'Budi', 'Al-Ghazali', '02', 'aktif'),
      ('s_keluar', '00103', 'Nonaktif', 'Al-Ghazali', '03', 'keluar'),
      ('s_mut', '00104', 'Santri Mutaqaddimah', 'B', '01', 'aktif'),
      ('s_c', '00105', 'Candra', 'C', '01', 'aktif');

    INSERT INTO riwayat_pendidikan VALUES
      ('rp_old', 's_old', 'k_old', 'aktif'),
      ('rp_ahmad', 's_ahmad', 'k2_1', 'aktif'),
      ('rp_budi', 's_budi', 'k2_1', 'aktif'),
      ('rp_keluar', 's_keluar', 'k2_1', 'aktif'),
      ('rp_mut', 's_mut', 'k_mut', 'aktif'),
      ('rp_c', 's_c', 'k2_2', 'aktif');

    -- Data ranking awal:
    -- 1. TA lama ranking 1 (harus terisolasi dari TA aktif)
    -- 2. Mutaqaddimah ranking 1 (tidak boleh muncul)
    -- 3. Santri keluar ranking 2 (tidak boleh muncul)
    -- 4. Ahmad ranking 1 dengan catatan wali kelas 'Rajin belajar'
    -- 5. Budi ranking 0 (catatan wali saja, belum juara -> tidak boleh ditarik sebagai juara <= 3)
    INSERT INTO ranking (id, riwayat_pendidikan_id, semester, jumlah_nilai, rata_rata, ranking_kelas, predikat, catatan_wali_kelas, sumber) VALUES
      ('r_old', 'rp_old', 1, 950, 95, 1, 'Mumtaz', NULL, 'guru'),
      ('r_mut', 'rp_mut', 1, 900, 90, 1, 'Mumtaz', NULL, 'guru'),
      ('r_keluar', 'rp_keluar', 1, 880, 88, 2, 'Mumtaz', NULL, 'guru'),
      ('r_ahmad', 'rp_ahmad', 1, 860, 86, 1, 'Mumtaz', 'Rajin belajar', 'guru'),
      ('r_budi', 'rp_budi', 1, NULL, NULL, 0, NULL, 'Tingkatkan kehadiran', 'guru');
  `)

  const dbStub = {
    query: async (sql, params = []) => db.prepare(sql).all(...params),
    queryOne: async (sql, params = []) => db.prepare(sql).get(...params) ?? null,
    execute: async (sql, params = []) => { db.prepare(sql).run(...params) },
    batch: async statements => {
      db.exec('BEGIN')
      try {
        for (const st of statements) db.prepare(st.sql).run(...(st.params || []))
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    generateId: () => crypto.randomUUID(),
  }

  let currentSession = { id: 'admin1', role: 'admin', roles: ['admin'], full_name: 'Admin' }
  const sessionStub = {
    getSession: async () => currentSession,
    hasAnyRole: (sess, roles) => Boolean(sess && roles.some(r => sess.roles.includes(r))),
    isDemo: sess => Boolean(sess && sess.roles.includes('demo')),
    isDemoSandboxRequest: sess => Boolean(sess && sess.roles.includes('demo') && sess.demoSandbox === true),
  }

  const actions = compileTs('app/dashboard/akademik/ranking/actions.ts', {
    '@/lib/db': dbStub,
    '@/lib/cache/master': {
      getCachedTahunAjaranAktif: async () => ({ id: 2, nama: '2026/2027', is_active: 1 }),
    },
    '@/lib/auth/session': sessionStub,
    '@/lib/activity-log': {
      actorFromSession: s => ({ id: s?.id || 'anon' }),
      logActivity: async () => {},
    },
    'next/cache': { revalidatePath: () => {} },
    '@/app/dashboard/akademik/leger/actions': {
      hitungDanSimpanLeger: async (kelasId) => {
        if (kelasId === 'k2_2') {
          return { error: 'Belum ada kitab yang di-assign untuk kelas ini di Pembagian Kitab Guru.' }
        }
        return { success: true, count: 2 }
      },
    },
    '@/lib/akademik/leger-utils': legerUtils,
    '@/lib/akademik/ranking-utils': rankingUtils,
  })

  // A. Role Guard: null, wali_kelas, dan non-sandbox demo ditolak
  currentSession = null
  assert.ok((await actions.getJuaraUmum(1)).error)
  assert.ok((await actions.saveKejuaraanRow(1, { kelas_id: 'k2_1', riwayat_pendidikan_id: 'rp_budi', ranking_kelas: 1, jumlah: 800, rata: 80 })).error)

  currentSession = { id: 'wali1', role: 'wali_kelas', roles: ['wali_kelas'], full_name: 'Wali' }
  assert.ok((await actions.getJuaraUmum(1)).error)
  assert.equal(Object.keys(await actions.getSantriByKelas(2)).length, 0)
  assert.ok((await actions.clearKejuaraanSlot(1, 'k2_1', 1)).error)
  assert.ok((await actions.recalcKejuaraanKelas(1, 'k2_1')).error)

  currentSession = { id: 'demo1', role: 'demo', roles: ['demo'], demoSandbox: false, full_name: 'Demo Prod' }
  assert.ok((await actions.saveKejuaraanRow(1, { kelas_id: 'k2_1', riwayat_pendidikan_id: 'rp_budi', ranking_kelas: 2, jumlah: 700, rata: 70 })).error)

  // B. Sekpen / Admin access + TA isolation + non-active / ranking=0 filtering
  currentSession = { id: 'sekpen1', role: 'sekpen', roles: ['sekpen'], full_name: 'Sekpen' }
  const dataTa2 = await actions.getJuaraUmum(1)
  assert.equal(dataTa2.tahunAjaranId, 2)
  assert.equal(dataTa2.tahunAjaranNama, '2026/2027')
  const kelasIds = Array.from(new Set(dataTa2.rows.map(r => r.kelas_id)))
  assert.deepEqual(kelasIds, ['k2_1', 'k2_2'], 'Hanya kelas TA 2 non-Mutaqaddimah yang boleh tampil')
  assert.equal(dataTa2.rows.find(r => r.kelas_id === 'k2_1' && r.rank === 1)?.santri_nama, 'Ahmad')
  assert.equal(dataTa2.rows.find(r => r.kelas_id === 'k2_1' && r.rank === 2)?.santri_nama, '', 'Santri keluar tidak boleh tampil sebagai Juara 2')

  const santriMapTa2 = await actions.getSantriByKelas(2)
  assert.deepEqual(Object.keys(santriMapTa2).sort(), ['k2_1', 'k2_2'])
  assert.ok(!santriMapTa2.k2_1.some(s => s.nama === 'Nonaktif'))

  const recalcList = await actions.getRecalcKelasList(2)
  assert.deepEqual(recalcList.map(r => r.id), ['k2_1', 'k2_2'])

  // C. Mengganti Juara 1 (Ahmad -> Budi): Ahmad dilepas (ranking_kelas=0, catatan_wali_kelas tetap!)
  const saveRes = await actions.saveKejuaraanRow(1, {
    kelas_id: 'k2_1',
    riwayat_pendidikan_id: 'rp_budi',
    ranking_kelas: 1,
    jumlah: 890,
    rata: 89,
  })
  assert.equal(saveRes.success, true)

  const ahmadAfter = db.prepare("SELECT ranking_kelas, sumber, catatan_wali_kelas FROM ranking WHERE riwayat_pendidikan_id = 'rp_ahmad' AND semester = 1").get()
  assert.equal(ahmadAfter.ranking_kelas, 0, 'Pemegang Juara 1 lama harus dilepas ke 0')
  assert.equal(ahmadAfter.catatan_wali_kelas, 'Rajin belajar', 'Catatan wali kelas tidak boleh ikut terhapus')

  const budiAfter = db.prepare("SELECT ranking_kelas, sumber, predikat, catatan_wali_kelas FROM ranking WHERE riwayat_pendidikan_id = 'rp_budi' AND semester = 1").get()
  assert.equal(budiAfter.ranking_kelas, 1)
  assert.equal(budiAfter.sumber, 'sekpen')
  assert.equal(budiAfter.predikat, 'Mumtaz')
  assert.equal(budiAfter.catatan_wali_kelas, 'Tingkatkan kehadiran')

  const countRank1 = db.prepare(`
    SELECT COUNT(*) AS cnt FROM ranking r
    JOIN riwayat_pendidikan rp ON rp.id = r.riwayat_pendidikan_id
    WHERE rp.kelas_id = 'k2_1' AND r.semester = 1 AND r.ranking_kelas = 1
  `).get()
  assert.equal(countRank1.cnt, 1, 'Tidak boleh ada dua Juara 1 dalam 1 kelas')

  // D. Import konfirmasi saat menimpa pemenang (Budi -> Ahmad di Juara 1, tambah Candra Juara 1 k2_2)
  const itemsUpdate = [
    { baris: 2, sheet: 'Juara 1', kelas_nama: 'Ibt 1A', ranking_kelas: 1, santri_nama: 'Ahmad', nis: '00101' },
    { baris: 3, sheet: 'Juara 1', kelas_nama: 'Ibt 1B', ranking_kelas: 1, santri_nama: 'Candra', nis: '00105' },
  ]
  const impNeedConfirm = await actions.importKejuaraan(1, 2, itemsUpdate)
  assert.equal(impNeedConfirm.needsConfirmation, true, 'Import yang mengubah juara harus minta konfirmasi dulu')

  const impCommitted = await actions.importKejuaraan(1, 2, itemsUpdate, { allowUpdate: true })
  assert.equal(impCommitted.success, true)
  assert.equal(impCommitted.inserted, 1)
  assert.equal(impCommitted.updated, 1)

  const afterImport = await actions.getJuaraUmum(1, 2)
  assert.equal(afterImport.rows.find(r => r.kelas_id === 'k2_1' && r.rank === 1)?.santri_nama, 'Ahmad')
  assert.equal(afterImport.rows.find(r => r.kelas_id === 'k2_2' && r.rank === 1)?.santri_nama, 'Candra')

  // E. Clear slot juara: ranking_kelas -> 0 tanpa hapus baris
  const clrRes = await actions.clearKejuaraanSlot(1, 'k2_1', 1)
  assert.equal(clrRes.success, true)
  const ahmadCleared = db.prepare("SELECT ranking_kelas, catatan_wali_kelas FROM ranking WHERE riwayat_pendidikan_id = 'rp_ahmad' AND semester = 1").get()
  assert.equal(ahmadCleared.ranking_kelas, 0)
  assert.equal(ahmadCleared.catatan_wali_kelas, 'Rajin belajar')

  // F. Recalc error surfacing (k2_2 belum punya Kitab Guru -> harus lapor error, bukan sukses palsu)
  const recalcFail = await actions.recalcKejuaraanKelas(1, 'k2_2')
  assert.ok(recalcFail.error && recalcFail.error.includes('Kitab Guru'))
  assert.equal(recalcFail.santriDihitung, 0)

  const recalcOk = await actions.recalcKejuaraanKelas(1, 'k2_1')
  assert.equal(recalcOk.success, true)
  assert.equal(recalcOk.santriDihitung, 2)
}

runDbIntegrationTests()
  .then(() => {
    console.log('PASS: test-kejuaraan (utils, mail-merge/lampiran-sk excel, role guard, multi-TA, slot swap/clear, import upsert & recalc errors)')
  })
  .catch(err => {
    console.error(err)
    process.exit(1)
  })
