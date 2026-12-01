// Klasifikasi Pra-Koperasi vs Koperasi pada titik cutover (WIB vs UTC).
const assert=require('node:assert/strict');
const {harness}=require('./finance-remediation-fixture.cjs');
const h=harness();
const fm=h.load('lib/finance/fund-management.ts');
let count=0;
async function test(name,fn){h.reset();await fn();count++;console.log('PASS '+name)}
const setCutover=v=>h.db.prepare(`INSERT INTO app_settings(key,value) VALUES('finance_koperasi_effective_at',?)
  ON CONFLICT(key) DO UPDATE SET value=excluded.value`).run(v);
const utc=wib=>new Date(wib).toISOString();
async function main(){
 await test('payments after a WIB cutover are KOPERASI on the same day (no 7-hour shift)',async()=>{
  setCutover('2026-12-01T08:00:00+07:00');
  assert.equal(await fm.resolveFundManagement(utc('2026-12-01T07:59:59+07:00'),'NEW_FINANCE'),'PRE_KOPERASI');
  assert.equal(await fm.resolveFundManagement(utc('2026-12-01T08:00:00+07:00'),'NEW_FINANCE'),'KOPERASI');
  assert.equal(await fm.resolveFundManagement(utc('2026-12-01T09:30:00+07:00'),'NEW_FINANCE'),'KOPERASI');
  assert.equal(await fm.resolveFundManagement(utc('2026-12-01T14:59:00+07:00'),'NEW_FINANCE'),'KOPERASI');
 });
 await test('midnight WIB cutover covers the early-morning UTC date boundary',async()=>{
  setCutover('2026-12-01T00:00:00+07:00');
  assert.equal(await fm.resolveFundManagement('2026-11-30T17:00:00.000Z','NEW_FINANCE'),'KOPERASI');
  assert.equal(await fm.resolveFundManagement('2026-11-30T16:59:59.999Z','NEW_FINANCE'),'PRE_KOPERASI');
 });
 await test('legacy bridge stays PRE_KOPERASI and no cutover means PRE_KOPERASI',async()=>{
  h.db.exec("DELETE FROM app_settings WHERE key='finance_koperasi_effective_at'");
  assert.equal(await fm.resolveFundManagement(utc('2027-01-01T10:00:00+07:00'),'NEW_FINANCE'),'PRE_KOPERASI');
  setCutover('');
  assert.equal(await fm.resolveFundManagement(utc('2027-01-01T10:00:00+07:00'),'NEW_FINANCE'),'PRE_KOPERASI');
  setCutover('2026-12-01T08:00:00+07:00');
  assert.equal(await fm.resolveFundManagement(utc('2027-01-01T10:00:00+07:00'),'LEGACY'),'PRE_KOPERASI');
 });
 await test('zone-less timestamps are treated as UTC like lib/db now()',async()=>{
  assert.equal(fm.isAtOrAfterKoperasiCutover('2026-12-01 01:00:00','2026-12-01T08:00:00+07:00'),true);
  assert.equal(fm.isAtOrAfterKoperasiCutover('2026-12-01 00:59:59','2026-12-01T08:00:00+07:00'),false);
 });
 await test('invalid timestamps fail closed instead of guessing',async()=>{
  setCutover('bukan-tanggal');
  await assert.rejects(()=>fm.resolveFundManagement(new Date().toISOString(),'NEW_FINANCE'),/tidak valid/);
  assert.throws(()=>fm.isAtOrAfterKoperasiCutover('x','2026-12-01T08:00:00+07:00'),/tidak valid/);
 });
 await test('fund view: everything before cutover, locked to Koperasi after',async()=>{
  const now=new Date('2026-12-01T10:00:00+07:00');
  h.db.exec("DELETE FROM app_settings WHERE key='finance_koperasi_effective_at'");
  let scope=await fm.getFundScope(now);
  assert.deepEqual(scope,{cutoverActive:false,effectiveAt:null});
  assert.equal(fm.resolveFundView(undefined,scope),'ALL');
  setCutover('2026-12-01T12:00:00+07:00');
  scope=await fm.getFundScope(now);
  assert.equal(scope.cutoverActive,false,'scheduled cutover is not active yet');
  assert.equal(fm.resolveFundView(undefined,scope),'ALL');
  scope=await fm.getFundScope(new Date('2026-12-01T12:00:00+07:00'));
  assert.equal(scope.cutoverActive,true);
  assert.equal(fm.resolveFundView(undefined,scope),'KOPERASI');
  // Terkunci: total penerimaan lama bukan urusan pengurus Koperasi.
  assert.equal(fm.resolveFundView('PRE_KOPERASI',scope),'KOPERASI');
  assert.equal(fm.resolveFundView('ALL',scope),'KOPERASI');
  assert.equal(fm.resolveFundView('bogus',scope),'KOPERASI');
  const before={cutoverActive:false,effectiveAt:null};
  assert.equal(fm.resolveFundView('PRE_KOPERASI',before),'PRE_KOPERASI');
  assert.equal(fm.resolveFundView('bogus',before),'ALL');
 });
 async function seedPayments(){
  h.db.exec(`CREATE TABLE IF NOT EXISTS kelas(id TEXT PRIMARY KEY,nama_kelas TEXT);
   CREATE TABLE IF NOT EXISTS riwayat_pendidikan(id TEXT PRIMARY KEY,santri_id TEXT,kelas_id TEXT,status_riwayat TEXT);`);
  const ins=h.db.prepare(`INSERT INTO finance_payments(id,payment_number,santri_id,channel,method,gross_amount,net_amount,
    status,paid_at,source,fund_management) VALUES(?,?,?,'CASH','TUNAI',?,?,'PAID',?,?,?)`);
  ins.run('p-legacy','PAY-LEG','student',70000,70000,'2026-11-10 12:00:00','LEGACY','PRE_KOPERASI');
  ins.run('p-pre','PAY-PRE','student',30000,30000,'2026-11-20T03:00:00.000Z','NEW_FINANCE','PRE_KOPERASI');
  ins.run('p-kop','PAY-KOP','student',50000,50000,'2026-12-01T03:00:00.000Z','NEW_FINANCE','KOPERASI');
 }
 await test('receipts report and history show only Koperasi after cutover, even when Pra-Koperasi is requested',async()=>{
  const {getReceiptsReport}=h.load('lib/finance/reports.ts');
  const {getGlobalTransactionHistory}=h.load('lib/finance/history.ts');
  await seedPayments();
  h.db.exec("DELETE FROM app_settings WHERE key='finance_koperasi_effective_at'");
  let r=await getReceiptsReport({});
  assert.equal(r.fund.view,'ALL');assert.equal(r.kpi.totalGross,150000);
  setCutover('2026-12-01T08:00:00+07:00');
  r=await getReceiptsReport({});
  assert.equal(r.fund.view,'KOPERASI');assert.equal(r.fund.cutoverActive,true);
  assert.equal(r.kpi.totalGross,50000);assert.deepEqual(r.items.map(i=>i.id),['p-kop']);
  assert.equal('hiddenPreKoperasiGross' in r.fund,false,'no Pra-Koperasi totals exposed');
  r=await getReceiptsReport({fundManagement:'PRE_KOPERASI'});
  assert.equal(r.fund.view,'KOPERASI');assert.equal(r.kpi.totalGross,50000);assert.equal(r.kpi.preKoperasiGross,0);
  assert.deepEqual(r.items.map(i=>i.id),['p-kop']);
  let hist=await getGlobalTransactionHistory({});
  assert.equal(hist.fund.view,'KOPERASI');
  assert.deepEqual(hist.items.filter(i=>i.sourceTable==='PAYMENT').map(i=>i.id),['p-kop']);
  hist=await getGlobalTransactionHistory({fundManagement:'PRE_KOPERASI'});
  assert.deepEqual(hist.items.filter(i=>i.sourceTable==='PAYMENT').map(i=>i.id),['p-kop']);
 });
 console.log(`${count} fund-management tests passed`);
}
main().catch(e=>{console.error(e);process.exit(1)});
