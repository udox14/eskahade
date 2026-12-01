// Filter tanggal keuangan per hari/bulan WIB untuk format waktu campuran, dan saldo laci.
const assert=require('node:assert/strict');
const {harness}=require('./finance-remediation-fixture.cjs');
const h=harness();
const wib=h.load('lib/finance/wib-date-sql.ts');
let count=0;
async function test(name,fn){h.reset();await fn();count++;console.log('PASS '+name)}
function prepare(){
 h.db.exec(`CREATE TABLE IF NOT EXISTS kelas(id TEXT PRIMARY KEY,nama_kelas TEXT);
  CREATE TABLE IF NOT EXISTS riwayat_pendidikan(id TEXT PRIMARY KEY,santri_id TEXT,kelas_id TEXT,status_riwayat TEXT);
  DELETE FROM app_settings WHERE key='finance_koperasi_effective_at';`);
 const ins=h.db.prepare(`INSERT INTO finance_payments(id,payment_number,santri_id,channel,method,gross_amount,net_amount,
   status,paid_at,source,fund_management) VALUES(?,?,'student','CASH','TUNAI',?,?,'PAID',?,?,?)`);
 // 1 Des 10:00 WIB (ISO UTC, sistem baru)
 ins.run('p-iso','PAY-ISO',1000,1000,'2026-12-01T03:00:00.000Z','NEW_FINANCE','KOPERASI');
 // 1 Des 00:30 WIB = 30 Nov 17:30 UTC
 ins.run('p-early','PAY-EARLY',2000,2000,'2026-11-30T17:30:00.000Z','NEW_FINANCE','KOPERASI');
 // format 'YYYY-MM-DD HH:MM:SS' (UTC) 30 Nov 19:00 WIB
 ins.run('p-legacy','PAY-LEG',4000,4000,'2026-11-30 12:00:00','NEW_FINANCE','PRE_KOPERASI');
 // 2 Des 06:59 WIB = 1 Des 23:59 UTC -> bukan 1 Des WIB
 ins.run('p-late','PAY-LATE',8000,8000,'2026-12-01T23:59:00.000Z','NEW_FINANCE','KOPERASI');
}
const ids=r=>r.items.map(i=>i.id).sort();
async function main(){
 await test('SQL helpers read every stored format as a WIB day/month',async()=>{
  for(const [v,d,m] of [['2026-12-01T03:00:00.000Z','2026-12-01','2026-12'],['2026-11-30T17:30:00.000Z','2026-12-01','2026-12'],
    ['2026-11-30 12:00:00','2026-11-30','2026-11'],['2026-12-01','2026-12-01','2026-12'],['2026-12-01T08:00:00+07:00','2026-12-01','2026-12']]){
   const row=h.db.prepare(`SELECT ${wib.wibDateSql('?')} d, ${wib.wibMonthSql('?')} m`).get(v,v);
   assert.equal(row.d,d,v);assert.equal(row.m,m,v);
  }
  assert.equal(wib.wibToday(new Date('2026-11-30T18:00:00Z')).date,'2026-12-01');
  assert.equal(wib.wibToday(new Date('2026-11-30T18:00:00Z')).month,'2026-12');
 });
 await test('invalid date/period inputs return nothing instead of comparing text',async()=>{
  const c=[],p=[];wib.pushWibDateRange(c,p,'x','2026-13',null);wib.pushWibPeriod(c,p,'x','Desember');
  assert.deepEqual(c,['1 = 0','1 = 0']);assert.deepEqual(p,[]);
  const c2=[],p2=[];wib.pushWibPeriod(c2,p2,'x','2026');assert.deepEqual(p2,['2026']);
  assert.deepEqual(wib.wibPeriodClause('x',undefined),{sql:'1 = 1',params:[]});
 });
 await test('receipts report: end date includes ISO payments and days follow WIB',async()=>{
  prepare();
  const {getReceiptsReport}=h.load('lib/finance/reports.ts');
  assert.deepEqual(ids(await getReceiptsReport({startDate:'2026-12-01',endDate:'2026-12-01'})),['p-early','p-iso']);
  assert.deepEqual(ids(await getReceiptsReport({startDate:'2026-11-30',endDate:'2026-11-30'})),['p-legacy']);
  assert.deepEqual(ids(await getReceiptsReport({period:'2026-12'})),['p-early','p-iso','p-late']);
  assert.deepEqual(ids(await getReceiptsReport({period:'2026-11'})),['p-legacy']);
 });
 await test('history: same WIB day boundaries',async()=>{
  prepare();
  const {getGlobalTransactionHistory}=h.load('lib/finance/history.ts');
  const r=await getGlobalTransactionHistory({startDate:'2026-12-01',endDate:'2026-12-01'});
  assert.deepEqual(r.items.filter(i=>i.sourceTable==='PAYMENT').map(i=>i.id).sort(),['p-early','p-iso']);
 });
 await test('cash drawer counts every cash payment recorded in the session, including Pra-Koperasi',async()=>{
  h.db.exec(`INSERT OR IGNORE INTO users(id,full_name) VALUES('kasir','Kasir');
   INSERT INTO finance_cash_sessions(id,session_code,operator_id,opened_at,opening_balance,status)
   VALUES('cs1','CS-1','kasir','2026-11-20T01:00:00.000Z',100000,'OPEN');`);
  const ins=h.db.prepare(`INSERT INTO finance_payments(id,payment_number,santri_id,channel,method,gross_amount,net_amount,
    status,paid_at,cash_session_id,source,fund_management) VALUES(?,?,'student','CASH','TUNAI',?,?,'PAID',?,'cs1','NEW_FINANCE',?)`);
  ins.run('c-pre','PAY-C1',70000,70000,'2026-11-20T02:00:00.000Z','PRE_KOPERASI');
  ins.run('c-kop','PAY-C2',30000,30000,'2026-12-01T02:00:00.000Z','KOPERASI');
  const {recalculateCashSession}=h.load('lib/finance/cash-session.ts');
  const s=await recalculateCashSession('cs1');
  assert.equal(s.expected_closing_balance,200000);
 });
 console.log(`${count} WIB date tests passed`);
}
main().catch(e=>{console.error(e);process.exit(1)});
