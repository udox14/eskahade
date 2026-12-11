/* eslint-disable @typescript-eslint/no-require-imports -- Isolated regression harness. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const XLSX = require('xlsx')
const { DatabaseSync } = require('node:sqlite')
const root = path.resolve(__dirname, '..')
function compile(file, stubs, globals = {}, suffix = '') {
  const source = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8') + suffix, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText
  const mod = { exports: {} }
  vm.runInNewContext(source, { module: mod, exports: mod.exports, console,
    require(name) { assert.ok(stubs[name], `Missing stub ${name}`); return stubs[name] }, ...globals }, { filename: file })
  return mod.exports
}
const model = compile('lib/akademik/guru-export.ts', {})
const workbook = compile('lib/akademik/guru-export-workbook.ts', { xlsx: XLSX })
const db = new DatabaseSync(':memory:')
db.exec(`
 CREATE TABLE users(id TEXT PRIMARY KEY);
 CREATE TABLE santri(id TEXT PRIMARY KEY, nis TEXT, nama_lengkap TEXT, asrama TEXT, kamar TEXT, status_global TEXT);
 CREATE TABLE riwayat_pendidikan(id TEXT PRIMARY KEY, santri_id TEXT, kelas_id TEXT, status_riwayat TEXT);
 CREATE TABLE kelas(id TEXT PRIMARY KEY, nama_kelas TEXT, tahun_ajaran_id INTEGER, marhalah_id INTEGER);
 CREATE TABLE tahun_ajaran(id INTEGER PRIMARY KEY,nama TEXT,is_active INTEGER);
 CREATE TABLE marhalah(id INTEGER PRIMARY KEY,nama TEXT);
 CREATE TABLE mapel(id INTEGER PRIMARY KEY,nama TEXT);
 CREATE TABLE kitab(id INTEGER PRIMARY KEY,mapel_id INTEGER REFERENCES mapel(id),marhalah_id INTEGER,tahun_ajaran_id INTEGER,nama_kitab TEXT NOT NULL);
 CREATE TABLE data_guru(id INTEGER PRIMARY KEY,nama_lengkap TEXT);
 CREATE TABLE fitur_akses(group_name TEXT,title TEXT,href TEXT UNIQUE,icon TEXT,roles TEXT,is_active INTEGER,urutan INTEGER,is_bottomnav INTEGER,bottomnav_urutan INTEGER);
 INSERT INTO users VALUES('u');
 INSERT INTO tahun_ajaran VALUES(1,'2026/2027',1);
 INSERT INTO marhalah VALUES(1,'Awal'),(2,'Saat Ini');
 INSERT INTO kelas VALUES('k1','Kelas 01',1,2),('other','Kelas Lain',1,1),('empty','Kosong',1,2);
 INSERT INTO santri VALUES('s1','00123','=SUM(1,2)','Asrama A','01','aktif'),('s2','00002','Santri Dua',NULL,NULL,'aktif'),('s3','003','Arsip',NULL,NULL,'arsip');
 INSERT INTO riwayat_pendidikan VALUES('r1','s1','k1','aktif'),('r2','s2','k1','aktif'),('r3','s3','k1','aktif'),('old-r1','s1','other','selesai');
 INSERT INTO mapel VALUES(1,'Fiqih'),(2,'Nahwu'),(3,'Luar');
 INSERT INTO kitab VALUES(10,1,2,1,'Safinatun Najah'),(20,2,2,1,'Jurumiyah'),(30,3,1,1,'Kitab Luar');
 INSERT INTO data_guru VALUES(1,'Guru');
`)
for (const name of ['0076_guru_nilai_harian_hafalan.sql', '0077_hafalan_paket_marhalah.sql', '0078_hafalan_progress_santri_scope.sql', '0079_hafalan_blok_ref.sql', '0080_hafalan_progress_highlight.sql']) db.exec(fs.readFileSync(path.join(root, 'migrations', name), 'utf8'))
db.exec(`ALTER TABLE nilai_harian_sesi ADD COLUMN kitab_id INTEGER REFERENCES kitab(id);`)
db.exec(`
 INSERT INTO nilai_harian_sesi(id,kelas_id,kitab_id,mapel_id,guru_id,tanggal,nama_sesi,kkm) VALUES
 ('a','k1',10,1,1,'2026-10-01','Sesi A',70),('b','k1',10,1,1,'2026-10-02','Sesi B',90),
 ('c','k1',20,2,1,'2026-10-03','Sesi C',60),('x','other',30,3,1,'2026-10-04','Rahasia',50);
 INSERT INTO nilai_harian_detail(id,sesi_id,riwayat_pendidikan_id,nilai) VALUES
 ('d1','a','r1',0),('d2','b','r1',80),('d3','c','r1',70),('d4','a','r2',100),('dx','x','r1',99);
 INSERT INTO hafalan_paket(id,jenis,nama,is_active) VALUES(1,'quran','Saat ini',1),(2,'quran','Lama',1),(3,'jurumiyah','Jurumiyah',1),(4,'hadits','Nonaktif',0),(5,'amtsilah','Amtsilah',1);
 INSERT INTO hafalan_paket_marhalah(paket_id,marhalah_id,jenis) VALUES(1,2,'quran'),(2,1,'quran'),(3,2,'jurumiyah'),(4,2,'hadits'),(5,2,'amtsilah');
 INSERT INTO hafalan_bab(id,jenis,marhalah_id,paket_id,judul,urutan,is_active) VALUES
 (1,'quran',2,1,'Al-Fatihah',1,1),(2,'quran',1,2,'Lama',1,1),(3,'jurumiyah',2,3,'Kalam',1,1),
 (4,'hadits',2,4,'Nonaktif',1,1),(5,'quran',2,1,'Bab Nonaktif',2,0),(6,'amtsilah',2,5,'Wazan',1,1);
 INSERT INTO hafalan_blok(id,bab_id,label,urutan,ref,is_active) VALUES
 (1,1,'Ayat 1',1,'quran:1:1',1),(2,2,'Lama',1,NULL,1),(3,3,'Kalam',1,'jurumiyah:kalam',1),
 (4,4,'Hadits Nonaktif',1,NULL,1),(5,5,'Bab Nonaktif',1,NULL,1),(6,1,'Blok Nonaktif',2,NULL,0),(7,6,'Wazan',1,NULL,1);
 INSERT INTO hafalan_progress(id,blok_id,riwayat_pendidikan_id,santri_id,marhalah_id,status,highlight) VALUES
 ('p1',1,'old-r1','s1',1,'hafal',NULL),('p2',2,'old-r1','s1',1,'hafal',NULL),
 ('p3',3,'r1','s1',2,'hafal','[0,1,1,-1,99,1.5,"2"]'),('p4',3,'old-r1','s1',1,'hafal','[1,2]'),
 ('p5',3,'r2','s2',2,'hafal','[0,1,2,3]'),('p6',7,'r1','s1',2,'proses',NULL);
`)
let featureAllowed = true, session = { id: 'u' }, failQuery = false
const reads = []
const dbApi = {
 async query(sql, params = []) { assert.ok(params.length<=100); reads.push(sql); if (failQuery) throw new Error('private database detail'); return db.prepare(sql).all(...params) },
 async queryOne(sql, params = []) { reads.push(sql); return db.prepare(sql).get(...params) ?? null },
}
const access = compile('lib/akademik/guru-access.ts', { '@/lib/db': dbApi, '@/lib/auth/session': {} })
const actions = compile('lib/akademik/guru-export-actions.ts', {
 '@/lib/auth/session': { async getSession() { return session } },
 '@/lib/auth/feature': { async canAccessFeatureForSession(_s, href) { assert.ok(['/dashboard/guru/hafalan','/dashboard/guru/nilai-harian'].includes(href)); return featureAllowed } },
 '@/lib/db': dbApi,
 './guru-access': { ...access, async ensureGuruFeatureSchema() {}, async canAccessKelas(_s, id) { return id === 'k1' || id === 'empty' } },
 '@/lib/hafalan/text': { resolveHafalanText: () => ({ arab: 'واحد اثنان ثلاثة أربعة' }) },
 './guru-export': model,
})
const rowObject = (sheet, row) => Object.fromEntries(sheet.headers.map((h, i) => [h, row[i]]))
const rows = sheet => sheet.rows.map(r => rowObject(sheet, r))
const request = (scope, extra = {}) => ({ module: 'nilai', kelasId: 'k1', scope, ...extra })
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
function nodes(tree) {
 if (!tree || typeof tree !== 'object') return []
 if (Array.isArray(tree)) return tree.flatMap(nodes)
 return [tree, ...nodes(tree.props?.children)]
}

function mount(props, api) {
 const state = [], effects = [], imports = [], cleanup = [], loaded = []
 let cursor = 0
 const jsx = (type, props) => ({ type, props })
 const stubs = {
  react: {
   useState(initial) { const i = cursor++; if (!(i in state)) state[i] = initial; return [state[i], v => { state[i] = typeof v === 'function' ? v(state[i]) : v }] },
   useRef(initial) { const i = cursor++; if (!(i in state)) state[i] = { current: initial }; return state[i] },
   useEffect(fn, deps) { const i = cursor++; if (!state[i] || deps.some((v, n) => v !== state[i][n])) { state[i] = deps; effects.push(() => { cleanup[i]?.(); cleanup[i] = fn() }) } },
  },
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'lucide-react': new Proxy({}, { get: (_, key) => key }),
  '@/lib/akademik/guru-export-actions': api,
  '@/lib/akademik/guru-export-workbook': { async downloadGuruWorkbook(doc, canDownload) { if (!canDownload()) return false; imports.push(doc); return true } },
 }
 const trackedStubs = new Proxy(stubs, { get(target, key) { loaded.push(key); return target[key] } })
 const component = compile('components/akademik/guru-export-button.tsx', trackedStubs, {}, '\nexport { ExportDialog };').ExportDialog
 const render = () => {
  cursor = 0
  const tree = component(props)
  const node = nodes(tree).find(n => n.type === 'dialog')
  node.props.ref.current = { showModal() {}, close() {} }
  effects.splice(0).forEach(fn => fn())
  return tree
 }
 render()
 return { render, imports, loaded, cleanup: () => cleanup.forEach(fn => fn?.()) }
}
async function run() {
 const options = await actions.getGuruExportOptions('nilai', 'k1')
 assert.equal(options.data.kitab.length, 2); assert.equal(options.data.sesi.length, 3)
 const all = await actions.getGuruExportData(request('semua'))
 assert.ok(all.ok); assert.deepEqual(Array.from(all.data.sheets,s=>s.name), ['Gabungan','Jurumiyah','Safinatun Najah'])
 assert.ok(all.data.sheets.every(s=>s.rows.length===2))
 const safinah = rows(all.data.sheets[2])[0]
 assert.equal(safinah['Rata-rata'], 40); assert.equal(safinah['Sesi A (2026-10-01)'],0); assert.equal(safinah['Sesi B (2026-10-02)'],80)
 assert.equal(rows(all.data.sheets[1])[1]['Sesi C (2026-10-03)'],null)
 const combined = rows(all.data.sheets[0])[0]
 assert.equal(combined['Safinatun Najah · Sesi A (2026-10-01)'],0); assert.equal(combined['Jurumiyah · Sesi C (2026-10-03)'],70)
 assert.equal(combined['Rata-rata'],50)
 const perKitab = await actions.getGuruExportData(request('kitab', { kitabIds: [10] }))
 assert.ok(perKitab.ok); assert.equal(perKitab.data.sheets.length,1)
 const multiKitab = await actions.getGuruExportData(request('kitab', { kitabIds: [20,10,10] }))
 assert.deepEqual(Array.from(multiKitab.data.sheets,s=>s.name),['Gabungan','Jurumiyah','Safinatun Najah'])
 const perSesi = await actions.getGuruExportData(request('sesi', { sesiIds: ['a'] }))
 assert.ok(perSesi.ok); assert.equal(perSesi.data.sheets.length,1); assert.equal(perSesi.data.sheets[0].rows.length,2)
 const multiSesi = await actions.getGuruExportData(request('sesi', { sesiIds:['c','a','a'] }))
 assert.deepEqual(Array.from(multiSesi.data.sheets,s=>s.name), ['Gabungan','Jurumiyah - Sesi C','Safinatun Najah - Sesi A'])
 assert.equal(multiSesi.data.sheets[0].headers.length,8)
 for (const req of [request('sesi',{sesiIds:['a','x']}), request('sesi',{sesiIds:[]}),request('sesi',{sesiIds:'a'}),request('kitab',{kitabIds:[10,30]}), request('kitab',{kitabIds:[]}),request('kitab',{kitabIds:['10']}), request('invalid')]) assert.equal((await actions.getGuruExportData(req)).ok, false)
 const hfOptions = await actions.getGuruExportOptions('hafalan','k1')
 assert.equal(hfOptions.data.jenis.length, 3)
 const hf = await actions.getGuruExportData({ module: 'hafalan', kelasId: 'k1', scope: 'semua' })
 assert.ok(hf.ok); assert.equal(hf.data.sheets.length,4); assert.ok(hf.data.sheets.every(s=>s.rows.length===2))
 const jurumiyah = rows(hf.data.sheets.find(s=>s.name==='Hafalan Jurumiyah'))
 assert.equal(jurumiyah[0]['Kata Dihafal'],3); assert.equal(jurumiyah[0].Proses,1); assert.equal(jurumiyah[0].Hafal,0)
 assert.equal(jurumiyah[1].Hafal,1)
 const quran = rows(hf.data.sheets.find(s=>s.name==="Hafalan Al-Qur'an"))
 assert.equal(quran[0].Hafal,1); assert.equal(quran[0]['Total Blok'],1)
 assert.ok(hf.data.sheets.every(s=>!s.name.includes('Hadits')))
 assert.equal(rows(hf.data.sheets[0])[0]['Hafalan Jurumiyah · Kata Dihafal'],3)
 const one = await actions.getGuruExportData({ module:'hafalan',kelasId:'k1',scope:'jenis',jenis:'quran' })
 assert.ok(one.ok); assert.equal(one.data.sheets.length,1); assert.equal(one.data.sheets[0].rows.length,2)
 for (const jenis of ['hadits','unknown']) assert.equal((await actions.getGuruExportData({ module:'hafalan',kelasId:'k1',scope:'jenis',jenis })).ok, false)
 db.exec('UPDATE hafalan_paket SET is_active=1 WHERE id=4')
 assert.ok((await actions.getGuruExportData({ module:'hafalan',kelasId:'k1',scope:'jenis',jenis:'hadits' })).ok)
 db.exec('UPDATE hafalan_paket SET is_active=0 WHERE id=4')
 assert.equal((await actions.getGuruExportData({ ...request('semua'), kelasId:'empty' })).ok, false)
 assert.equal((await actions.getGuruExportData({ ...request('semua'), kelasId:'other' })).ok, false)
 session = null; assert.equal((await actions.getGuruExportData(request('semua'))).ok, false); session = { id:'u' }
 featureAllowed = false; assert.equal((await actions.getGuruExportOptions('nilai','k1')).ok, false); assert.equal((await actions.getGuruExportData(request('semua'))).ok, false); featureAllowed = true
 failQuery = true
 const failed = await actions.getGuruExportData(request('semua'))
 assert.equal(failed.ok, false); assert.ok(!failed.error.includes('private')); failQuery = false

 for (const doc of [all.data, hf.data, multiSesi.data, perSesi.data]) {
  const built = workbook.buildGuruWorkbook(XLSX, doc)
  const read = XLSX.read(XLSX.write(built, { type:'buffer', bookType:'xlsx' }), { type:'buffer' })
  // A successful SheetJS read does not validate Excel's named-range formulas.
  // In particular, ASCII apostrophes inside worksheet names must be escaped.
  for (const named of read.Workbook.Names ?? []) {
   if (named.Name !== '_xlnm._FilterDatabase') continue
   const name=read.SheetNames[named.Sheet]
   const expected=`'${name.replace(/'/g,"''")}'!${built.Sheets[name]['!autofilter'].ref}`
   assert.equal(named.Ref,expected,'Excel filter range must quote its worksheet name correctly')
  }
  assert.equal(read.SheetNames.length,doc.sheets.length); assert.ok(!read.SheetNames.includes('Detail'))
  for(const name of read.SheetNames) {
   const sheet=read.Sheets[name]
   assert.equal(sheet.B8.t,'s'); assert.equal(sheet.B8.v,'00123')
   assert.equal(sheet.C8.t,'s'); assert.equal(sheet.C8.v,'=SUM(1,2)'); assert.equal(sheet.C8.f,undefined)
   assert.equal(sheet.A8.t,'n'); assert.equal(sheet.B3.v,'2026/2027')
   const data=XLSX.utils.sheet_to_json(sheet,{range:6})
   assert.equal(data.length,2); assert.equal(new Set(data.map(r=>r.NIS)).size,2)
  }
  assert.ok(!/[<>:"/\\|?*]/.test(workbook.safeExportFilename(doc)))
 }
 const singleBook=workbook.buildGuruWorkbook(XLSX,perSesi.data)
 assert.equal(XLSX.utils.sheet_to_json(singleBook.Sheets[singleBook.SheetNames[0]],{range:6})[0]['Sesi A (2026-10-01)'],0)
 const odd={...all.data,sheets:['Gabungan','Gabungan','gabungan','Nama/:*?[] Sangat Panjang Sekali 123456789','Nama/:*?[] Sangat Panjang Sekali 123456789',"O'Brien",'O’Brien'].map(name=>({...all.data.sheets[1],name}))}
 const oddBook=workbook.buildGuruWorkbook(XLSX,odd)
 assert.equal(new Set(oddBook.SheetNames.map(n=>n.toLowerCase())).size,7)
 assert.equal(oddBook.SheetNames.filter(n=>n.startsWith('O’Brien')).length,2)
 assert.ok(oddBook.SheetNames.every(n=>n.length<=31&&!/[\\/?*\[\]:]/.test(n)))
 db.exec('BEGIN')
 try {
  const ids=Array.from({length:95},(_,i)=>`bulk-${i}`)
  const insert=db.prepare("INSERT INTO nilai_harian_sesi(id,kelas_id,kitab_id,mapel_id,guru_id,tanggal,nama_sesi,kkm) VALUES(?,'k1',10,1,1,'2026-10-05','Ulangan',70)")
  ids.forEach(id=>insert.run(id))
  db.prepare("INSERT INTO nilai_harian_detail(id,sesi_id,riwayat_pendidikan_id,nilai) VALUES('bulk-score',?,'r1',88)").run(ids[94])
  const many=await actions.getGuruExportData(request('sesi',{sesiIds:ids}))
  assert.ok(many.ok); assert.equal(many.data.sheets.length,96)
  assert.equal(new Set(many.data.sheets[0].headers).size,many.data.sheets[0].headers.length)
  assert.ok(many.data.sheets[0].rows[0].includes(88))
  assert.equal(workbook.buildGuruWorkbook(XLSX,many.data).SheetNames.length,96)
 } finally {db.exec('ROLLBACK')}
 console.log('PASS: multi-selection, column-based scores, one row per santri, separate/combined sheets, authorization, historical/current hafalan, XLSX readback, text cells and safe sheet names')

 let blocked = false, calls = 0, closed = 0
 const waiting = deferred()
 const props = { module:'nilai',kelasId:'k1',kelasNama:'Kelas 01',tahunAjaran:'2026/2027',kitabId:10,sesiId:'a',getBlocked:() => blocked,onClose:() => closed++ }
 const client = mount(props, { getGuruExportOptions:async () => options, getGuruExportData:async () => { calls++; return waiting.promise } })
 await flush()
 assert.ok(!client.loaded.includes('@/lib/akademik/guru-export-workbook'))
 let tree = client.render()
 const selects = nodes(tree).filter(n => n.type === 'select')
 assert.equal(selects[0].props.value,'sesi')
 assert.equal(nodes(tree).filter(n=>n.type==='input'&&n.props.type==='checkbox').filter(n=>n.props.checked).length,1)
 const button = () => nodes(client.render()).find(n => n.type === 'button' && n.props.children?.includes?.('Unduh Excel'))
 blocked = true; assert.equal(button().props.disabled,true); await button().props.onClick(); assert.equal(calls,0)
 blocked = false
 const clickDownload = button().props.onClick
 const download = clickDownload(); clickDownload(); assert.equal(calls,1)
 waiting.resolve(perSesi); await download; await flush(); assert.equal(client.imports.length,1); assert.equal(closed,1)
 client.cleanup()

 const late = deferred()
 const cancelled = mount({ ...props }, { getGuruExportOptions:async () => options,getGuruExportData:async () => late.promise })
 await flush()
 const downloading = nodes(cancelled.render()).find(n => n.type === 'button' && n.props.children?.includes?.('Unduh Excel')).props.onClick()
 cancelled.cleanup(); late.resolve(perSesi); await downloading; assert.equal(cancelled.imports.length,0)
 let failOptions = true
 const retry = mount(props, { getGuruExportOptions:async () => { if (failOptions) throw Error('network'); return options },getGuruExportData:async () => ({ ok:false,error:'Data kosong' }) })
 await flush(); assert.ok(nodes(retry.render()).some(n => n.props?.role === 'alert'))
 failOptions = false
 nodes(retry.render()).find(n => n.props?.children === 'Coba lagi').props.onClick(); retry.render(); await flush()
 const retryDownload = nodes(retry.render()).find(n => n.type === 'button' && n.props.children?.includes?.('Unduh Excel'))
 await retryDownload.props.onClick(); assert.ok(nodes(retry.render()).some(n => n.props?.role === 'alert' && n.props.children === 'Data kosong'))
 retry.cleanup()
 for (const [defaults, expected] of [
  [{ module:'nilai',kitabId:null,sesiId:null },'semua'],
  [{ module:'nilai',kitabId:10,sesiId:null },'kitab'],
  [{ module:'hafalan',jenis:'jurumiyah' },'jenis'],
  [{ module:'hafalan',jenis:null },'semua'],
 ]) {
  const modal = mount({ ...props, ...defaults }, { getGuruExportOptions:async () => defaults.module === 'hafalan' ? hfOptions : options })
  await flush()
  assert.equal(nodes(modal.render()).find(n => n.type === 'select').props.value, expected)
  modal.cleanup()
 }
 for (const mode of ['kitab','sesi']) {
  let exported
  const modal=mount({...props,sesiId:mode==='sesi'?'a':null},{getGuruExportOptions:async()=>options,getGuruExportData:async req=>{exported=req;return perSesi}})
  await flush()
  const checkboxes=nodes(modal.render()).filter(n=>n.type==='input'&&n.props.type==='checkbox')
  checkboxes[mode==='kitab'?0:0].props.onChange({target:{checked:true}})
  await nodes(modal.render()).find(n=>n.type==='button'&&n.props.children?.includes?.('Unduh Excel')).props.onClick()
  assert.deepEqual(Array.from(mode==='kitab'?exported.kitabIds:exported.sesiIds),mode==='kitab'?[10,20]:['a','c'])
  modal.cleanup()
 }
 console.log('PASS: modal defaults, blocked saves, duplicate clicks, cancelled download, option retry and export failure')
}
run().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => db.close())
