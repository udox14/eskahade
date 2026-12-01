// Audit 2026-12-01: tunggakan = jatuh tempo & tertagih; alokasi manual tidak boleh ke tagihan
// yang dibebaskan modul lama atau milik santri lain.
const assert=require('node:assert/strict');
const {harness}=require('./finance-remediation-fixture.cjs');
const h=harness();
let count=0;
async function test(name,fn){h.reset();prepare();await fn();count++;console.log('PASS '+name)}
function prepare(){
 h.db.exec(`CREATE TABLE IF NOT EXISTS kelas(id TEXT PRIMARY KEY,nama_kelas TEXT);
  CREATE TABLE IF NOT EXISTS riwayat_pendidikan(id TEXT PRIMARY KEY,santri_id TEXT,kelas_id TEXT,status_riwayat TEXT);
  CREATE TABLE IF NOT EXISTS tahun_ajaran(id INTEGER PRIMARY KEY,nama TEXT);
  INSERT OR IGNORE INTO users(id,full_name) VALUES('admin','Admin');`);
 try{h.db.exec('ALTER TABLE santri ADD COLUMN no_wa_ortu TEXT')}catch{}
 const ob=h.db.prepare(`INSERT INTO finance_obligations(id,santri_id,item_type,period,amount_expected,status) VALUES(?,?,?,?,?,'UNPAID')`);
 const {billingClock}=h.load('lib/finance/billing-periods.ts');
 const now=billingClock().monthly;const [y,m]=now.split('-').map(Number);
 const next=new Date(Date.UTC(y,m,1)).toISOString().slice(0,7);
 ob.run('o-due','student','SPP',now,70000);
 ob.run('o-future','student','SPP',next,70000);
 ob.run('o-waived','student','SPP','2026-08',70000);
 ob.run('o-other','other','SPP',now,70000);
 h.db.prepare(`INSERT INTO spp_tagihan_ditiadakan(id,santri_id,tahun,bulan,is_active) VALUES('w1','student',2026,8,1)`).run();
}
async function main(){
 await test('arrears report counts only due, collectible obligations',async()=>{
  const {getArrearsReport}=h.load('lib/finance/reports.ts');
  const r=await getArrearsReport({santriId:'student'});
  assert.deepEqual(r.items.map(i=>i.obligationId).sort(),['o-due']);
  assert.equal(r.kpi.totalArrears,70000);
 });
 async function seedUnallocated(){
  h.db.exec(`INSERT INTO finance_payments(id,payment_number,santri_id,channel,method,gross_amount,net_amount,status,
     allocation_status,paid_at,source,fund_management,unique_code_amount,bri_trx_id,bri_payment_request_id)
   VALUES('pay-u','PAY-U','student','BRI','BRIVA',70000,70000,'PAID','UNALLOCATED','2026-12-01T03:00:00.000Z','NEW_FINANCE','KOPERASI',0,'trx-1','req-1');
   INSERT INTO finance_reconciliation_items(id,payment_id,internal_amount,external_amount,discrepancy_amount,match_status)
   VALUES('ri-1','pay-u',70000,70000,70000,'UNALLOCATED_TRANSFER');`);
 }
 const alloc=(obligationId)=>({reconciliationItemId:'ri-1',santriId:'student',resolutionNotes:'cek mutasi',resolvedBy:'admin',
  allocations:[{targetType:'OBLIGATION',itemType:'SPP',obligationId,amount:70000}]});
 await test('manual allocation refuses a bill waived in the old module',async()=>{
  await seedUnallocated();
  const rec=h.load('lib/finance/reconciliation.ts');
  await assert.rejects(()=>rec.resolveUnallocatedManualAllocation(alloc('o-waived')),/dibebaskan\/ditiadakan/);
  assert.equal(h.db.prepare("SELECT amount_paid FROM finance_obligations WHERE id='o-waived'").get().amount_paid,0);
 });
 await test("manual allocation refuses another santri's bill",async()=>{
  await seedUnallocated();
  const rec=h.load('lib/finance/reconciliation.ts');
  await assert.rejects(()=>rec.resolveUnallocatedManualAllocation(alloc('o-other')),/bukan milik santri tujuan/);
  assert.equal(h.db.prepare("SELECT amount_paid FROM finance_obligations WHERE id='o-other'").get().amount_paid,0);
 });
 console.log(`${count} audit guard tests passed`);
}
main().catch(e=>{console.error(e);process.exit(1)});
