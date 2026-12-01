// Status Pembayaran: optimasi beban D1 harus menghasilkan angka IDENTIK dengan implementasi lama.
// Pembanding memakai salinan beku SQL/algoritme lama (di bawah) terhadap fixture migrasi asli.
// Tidak ada akses remote.
const assert=require('node:assert/strict');
const {harness}=require('./finance-remediation-fixture.cjs');
const h=harness();
const legacy=h.load('lib/finance/billing-legacy.ts');
const {serviceBillingSql}=h.load('lib/finance/billing-cutover.ts');
const {nonBillableSantriSqlPredicate,nonBillableItemSqlPredicate}=h.load('lib/finance/non-billable-santri.ts');
const {overdueBillingSql}=h.load('lib/finance/billing-periods.ts');
const {FINANCE_CUTOVER_START_ANNUAL,FINANCE_CUTOVER_START_MONTHLY}=h.load('lib/finance/legacy-reader.ts');
const matrix=h.load('lib/finance/matrix.ts');
const actions=h.load('app/dashboard/keuangan/status-pembayaran/actions.ts');

// ─── Salinan beku SQL lama (sebelum gating item pada bukti legacy) ───────────────
const SPP_PREFIX='LEGACY_SPP_LOG:',ANNUAL_PREFIX='LEGACY_PEMBAYARAN_TAHUNAN:';
const ANNUAL_ITEMS=`pt.jenis_biaya IN ('BANGUNAN','EHB','EKSKUL','KESEHATAN')`;
const oldSpp=`
 SELECT sl.santri_id,'SPP' AS item_type,printf('%04d-%02d',sl.tahun,sl.bulan) AS period,
   sl.nominal_bayar AS amount,0 AS voided,('${SPP_PREFIX}'||sl.id) AS reference
 FROM spp_log sl`;
const oldAnnual=`
 SELECT pt.santri_id,CASE WHEN pt.jenis_biaya='BANGUNAN' THEN 'USPP' ELSE pt.jenis_biaya END,
   CASE WHEN pt.jenis_biaya='BANGUNAN' THEN 'LIFETIME'
     ELSE COALESCE(CAST(pt.tahun_tagihan AS TEXT),substr(ta.nama,1,4)) END,
   pt.nominal_bayar,CASE WHEN pt.status='VOID' THEN 1 ELSE 0 END,
   ('${ANNUAL_PREFIX}'||pt.id)
 FROM pembayaran_tahunan pt LEFT JOIN tahun_ajaran ta ON ta.id=pt.tahun_ajaran_id
 WHERE ${ANNUAL_ITEMS}`;
const oldEvidence=`${oldSpp}
 UNION ALL${oldAnnual}`;
const oldEvidenceForSantri=s=>`${oldSpp} WHERE sl.santri_id=${s}
 UNION ALL${oldAnnual} AND pt.santri_id=${s}`;
const oldRefExists=r=>`(EXISTS(SELECT 1 FROM spp_log sl
      WHERE substr(${r},1,${SPP_PREFIX.length})='${SPP_PREFIX}' AND sl.id=substr(${r},${SPP_PREFIX.length+1}))
    OR EXISTS(SELECT 1 FROM pembayaran_tahunan pt
      WHERE substr(${r},1,${ANNUAL_PREFIX.length})='${ANNUAL_PREFIX}' AND pt.id=substr(${r},${ANNUAL_PREFIX.length+1})
        AND ${ANNUAL_ITEMS}))`;
const oldOrphan=a=>`EXISTS(SELECT 1 FROM finance_allocations oa JOIN finance_payments op ON op.id=oa.payment_id
      WHERE oa.obligation_id=${a}.id AND op.source='LEGACY'
        AND oa.amount-COALESCE((SELECT SUM(ci.amount) FROM finance_correction_items ci WHERE ci.target_allocation_id=oa.id),0)>0
        AND (op.external_reference LIKE 'LEGACY_SPP_LOG:%' OR op.external_reference LIKE 'LEGACY_PEMBAYARAN_TAHUNAN:%')
        AND NOT ${oldRefExists('op.external_reference')})`;
const oldReview=a=>`(EXISTS (SELECT 1 FROM (${oldEvidenceForSantri(`${a}.santri_id`)}) be
    WHERE be.santri_id=${a}.santri_id AND be.item_type=${a}.item_type
      AND (be.period=${a}.period OR be.period IS NULL)
      AND (be.period IS NULL OR (be.voided=0 AND (be.amount<=0 OR
        be.amount<>COALESCE((SELECT SUM(a.amount-COALESCE((SELECT SUM(ci.amount)
          FROM finance_correction_items ci WHERE ci.target_allocation_id=a.id),0))
          FROM finance_allocations a JOIN finance_payments p ON p.id=a.payment_id
          WHERE p.channel='CASH' AND p.external_reference=be.reference AND a.obligation_id=${a}.id),0)))
        OR (be.voided=1 AND COALESCE((SELECT SUM(a.amount-COALESCE((SELECT SUM(ci.amount)
          FROM finance_correction_items ci WHERE ci.target_allocation_id=a.id),0))
          FROM finance_allocations a JOIN finance_payments p ON p.id=a.payment_id
          WHERE p.channel='CASH' AND p.external_reference=be.reference AND a.obligation_id=${a}.id),0)>0)))
    OR ${oldOrphan(a)})`;
function oldCollectible(a='o'){
 const billable=`EXISTS(SELECT 1 FROM santri bstudent WHERE bstudent.id=${a}.santri_id
    AND ${nonBillableSantriSqlPredicate('bstudent.asrama')}
    AND (${a}.item_type NOT IN ('UANG_MAKAN','UANG_NYUCI') OR
      ${nonBillableItemSqlPredicate('bstudent.asrama','bstudent.kategori_santri','UANG_MAKAN')}))`;
 return `(NOT (${oldReview(a)}) AND NOT ${legacy.legacyExemptSql(a)} AND ${billable} AND ${serviceBillingSql(a)})`;
}
async function oldBillingReviewCount(store,santriId){
 const row=await store.queryOne(`SELECT COUNT(*) count FROM (${oldEvidence}) be
    JOIN santri bs ON bs.id=be.santri_id
    LEFT JOIN finance_obligations o ON o.santri_id=be.santri_id AND o.item_type=be.item_type AND o.period=be.period
    WHERE bs.status_global='aktif' AND ${nonBillableSantriSqlPredicate('bs.asrama')}
      ${santriId?'AND be.santri_id=?':''}
      AND (be.period IS NULL OR be.period='LIFETIME' OR (length(be.period)=7 AND be.period>='${FINANCE_CUTOVER_START_MONTHLY}')
        OR (length(be.period)=4 AND CAST(be.period AS INTEGER)>=${FINANCE_CUTOVER_START_ANNUAL}))
      AND ((be.voided=0 AND o.id IS NULL) OR (o.id IS NOT NULL AND ${oldReview('o')}))`,santriId?[santriId]:[]);
 const orphan=await store.queryOne(`SELECT COUNT(*) count FROM finance_obligations o
    JOIN santri bs ON bs.id=o.santri_id WHERE bs.status_global='aktif'
    AND ${nonBillableSantriSqlPredicate('bs.asrama')} ${santriId?'AND o.santri_id=?':''}
    AND ${oldOrphan('o')} AND NOT EXISTS(SELECT 1 FROM (${oldEvidenceForSantri('o.santri_id')}) be
      WHERE be.santri_id=o.santri_id AND be.item_type=o.item_type AND (be.period=o.period OR be.period IS NULL))`,santriId?[santriId]:[]);
 return (row?.count??0)+(orphan?.count??0);
}
// Algoritme KPI lama getStatusPembayaranData: legacy & tunggakan per potongan 80 id santri.
async function oldMatrixAndKpi(p){
 const currentPeriod=p.currentDateOverride.slice(0,7);
 const selectedPeriod=p.period||currentPeriod;
 const at=new Date(`${currentPeriod}-15T12:00:00+07:00`);
 const raw=await matrix.getStudentsObligationMatrix(selectedPeriod==='ALL'?currentPeriod:selectedPeriod,{asrama:p.asrama,search:p.search},at);
 const ids=raw.map(i=>i.santriId);const legacyMap=new Map();
 for(let i=0;i<ids.length;i+=80){const c=ids.slice(i,i+80);
  for(const r of h.db.prepare(`SELECT santri_id, nominal_tagihan FROM spp_tunggakan_historis WHERE santri_id IN (${c.map(()=>'?').join(',')})
    AND status = 'BELUM_LUNAS' AND (tahun * 100 + bulan) < 202607`).all(...c)){
   const prev=legacyMap.get(r.santri_id)??{total:0,count:0};legacyMap.set(r.santri_id,{total:prev.total+(r.nominal_tagihan??0),count:prev.count+1});}}
 const enriched=raw.map(item=>{const l=legacyMap.get(item.santriId)??{total:0,count:0};
  return {...item,legacyTunggakanSpp:l.total,hasLegacyTunggakan:l.total>0,legacyTunggakanCount:l.count,adjustedTotalRemaining:item.totalRemaining+l.total,isPreCutoverPeriod:selectedPeriod<FINANCE_CUTOVER_START_MONTHLY}});
 let totalLunas=0,totalBelumLunas=0,totalTunggakanNominal=0;
 for(const it of enriched){if((it.overallStatus==='LUNAS'||it.overallStatus==='BEBAS')&&!it.hasLegacyTunggakan)totalLunas++;else totalBelumLunas++;totalTunggakanNominal+=it.legacyTunggakanSpp}
 for(let i=0;i<ids.length;i+=80){const c=ids.slice(i,i+80);
  const t=h.db.prepare(`SELECT COALESCE(SUM(MAX(0,o.amount_expected-o.amount_exempted-
    (SELECT COALESCE(SUM(a.amount),0) FROM finance_allocations a WHERE a.obligation_id=o.id)+
    (SELECT COALESCE(SUM(ci.amount),0) FROM finance_correction_items ci WHERE ci.obligation_id=o.id))),0) amount
    FROM finance_obligations o WHERE o.santri_id IN (${c.map(()=>'?').join(',')})
    AND o.status<>'EXEMPTED' AND ${overdueBillingSql('o',at)} AND ${oldCollectible('o')}`).get(...c);
  totalTunggakanNominal+=t?.amount??0}
 return {enriched,kpi:{totalSantri:enriched.length,totalLunas,totalBelumLunas,totalTunggakanNominal}};
}

// ─── Fixture kaya: >80 santri (lintas potongan lama), kasus legacy/koreksi/pembebasan ──
let seed=20261201;const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648};
const pick=a=>a[Math.floor(rnd()*a.length)];
function buildFixture(santriCount){
 h.reset();const db=h.db;
 for(const t of db.prepare("SELECT name FROM sqlite_master WHERE type='trigger'").all())db.exec(`DROP TRIGGER "${t.name}"`);
 db.exec(`DELETE FROM santri;INSERT INTO tahun_ajaran VALUES(1,'2025/2026',0);`);
 const ins=(sql,...p)=>db.prepare(sql).run(...p);
 const names=['Ahmad','Budi','Citra','Dewi','Eko','Fajar','Gita','Hasan','Ahmadi','Zaki'];
 const asramas=['ASRAMA A','ASRAMA B','ASRAMA C','AL-BAGHORY',' al-baghory ',null];
 let pay=0,alloc=0,corr=0,legacyId=0;
 const payment=(santri,amount,{source='NEW_FINANCE',ref=null,channel='CASH',paidAt}={})=>{const id='pay-'+(++pay);
  ins(`INSERT INTO finance_payments(id,payment_number,santri_id,channel,method,gross_amount,net_amount,paid_at,source,fund_management,external_reference)
   VALUES(?,?,?,?,?,?,?,?,?,?,?)`,id,'P'+pay,santri,channel,channel==='BRI'?'BRI_VA':'CASH',amount,amount,paidAt||`2026-${String(1+Math.floor(rnd()*12)).padStart(2,'0')}-0${1+Math.floor(rnd()*8)}T0${Math.floor(rnd()*9)}:00:00Z`,source,source==='LEGACY'?'PRE_KOPERASI':'KOPERASI',ref);return id};
 const allocate=(paymentId,ob,amount)=>{const id='al-'+(++alloc);
  ins(`INSERT INTO finance_allocations(id,payment_id,obligation_id,target_type,item_type,amount) VALUES(?,?,?,?,?,?)`,id,paymentId,ob.id,'OBLIGATION',ob.item,amount);return id};
 const correct=(paymentId,allocId,ob,amount)=>{const c='corr-'+(++corr);
  ins(`INSERT INTO finance_corrections(id,correction_number,correction_type,target_payment_id,total_amount,reason,created_by) VALUES(?,?,?,?,?,?,?)`,c,'C'+corr,'REVERSAL',paymentId,amount,'fixture','admin');
  ins(`INSERT INTO finance_correction_items(id,correction_id,target_allocation_id,obligation_id,target_type,amount) VALUES(?,?,?,?,?,?)`,'ci-'+corr,c,allocId,ob.id,'OBLIGATION',amount)};
 for(let i=0;i<santriCount;i++){
  const sid='s'+String(i).padStart(4,'0');
  ins(`INSERT INTO santri(id,nis,nama_lengkap,status_global,asrama,kamar,kategori_santri,kelas_sekolah,bebas_spp,tempat_makan_id,tempat_mencuci_id)
   VALUES(?,?,?,?,?,?,?,?,?,?,?)`,sid,String(5000+i),pick(names)+' '+i,rnd()<0.08?'keluar':'aktif',pick(asramas),'K'+(i%7),
   pick(['REGULER','SADESA',null,'sadesa ']),pick(['7A','8B','9C',null]),rnd()<0.05?1:0,'provider-meal','provider-wash');
  const obs=[];
  for(const per of ['2026-06','2026-07','2026-08','2026-09','2026-10','2026-11','2026-12','2027-01'])if(rnd()<0.85)obs.push({item:'SPP',per,amt:70000});
  for(const per of ['2026-09','2026-10','2026-11','2026-12'])for(const item of ['UANG_MAKAN','UANG_NYUCI'])if(rnd()<0.6)obs.push({item,per,amt:item==='UANG_MAKAN'?300000:50000,prov:item==='UANG_MAKAN'?'provider-meal':'provider-wash'});
  for(const per of ['2025','2026'])for(const item of ['EHB','EKSKUL','KESEHATAN'])if(rnd()<0.7)obs.push({item,per,amt:100000});
  if(rnd()<0.5)obs.push({item:'USPP',per:'LIFETIME',amt:1000000});
  for(const o of obs){
   o.id=`${sid}-${o.item}-${o.per}`;
   const exempted=rnd()<0.1?o.amt:rnd()<0.1?Math.floor(o.amt/2):0;
   ins(`INSERT INTO finance_obligations(id,santri_id,item_type,period,amount_expected,amount_exempted,amount_paid,status,provider_id) VALUES(?,?,?,?,?,?,?,?,?)`,
    o.id,sid,o.item,o.per,o.amt,exempted,Math.floor(rnd()*3)*Math.floor(o.amt/2),exempted===o.amt&&rnd()<0.7?'EXEMPTED':pick(['UNPAID','PARTIALLY_PAID','PAID']),o.prov||null);
   const r=rnd();
   if(r<0.3){const p=payment(sid,o.amt);const a=allocate(p,o,rnd()<0.5?o.amt:Math.floor(o.amt/3));if(rnd()<0.15)correct(p,a,o,Math.floor(o.amt/5))}
   else if(r<0.55&&(o.item==='SPP'||['EHB','EKSKUL','KESEHATAN','USPP'].includes(o.item))){
    // Bukti modul lama + cermin LEGACY: cocok, nominal beda, void, atau yatim.
    const lid='L'+(++legacyId);const kind=pick(['match','match','match','mismatch','orphan','void','nomirror']);
    const amount=kind==='mismatch'?o.amt-1000:o.amt;
    if(o.item==='SPP'){const [y,m]=o.per.split('-').map(Number);if(kind!=='orphan')ins(`INSERT INTO spp_log(id,santri_id,bulan,tahun,nominal_bayar) VALUES(?,?,?,?,?)`,lid,sid,m,y,o.amt)}
    else if(kind!=='orphan'){const jenis=o.item==='USPP'?'BANGUNAN':o.item;const nullYear=o.item!=='USPP'&&rnd()<0.3;
     ins(`INSERT INTO pembayaran_tahunan(id,santri_id,jenis_biaya,tahun_tagihan,tahun_ajaran_id,nominal_bayar,status) VALUES(?,?,?,?,?,?,?)`,
      lid,sid,jenis,o.item==='USPP'||nullYear?null:Number(o.per),nullYear?(o.per==='2025'?1:2):null,o.amt,kind==='void'?'VOID':'AKTIF')}
    if(kind!=='nomirror'){const ref=(o.item==='SPP'?SPP_PREFIX:ANNUAL_PREFIX)+lid;
     const p=payment(sid,amount,{source:'LEGACY',ref});const a=allocate(p,o,amount);if(kind==='void'&&rnd()<0.3)correct(p,a,o,amount)}
   }
  }
  // Bukti legacy tanpa kewajiban (dihitung billingReviewCount) & sebelum cutover.
  if(rnd()<0.15)ins(`INSERT INTO spp_log(id,santri_id,bulan,tahun,nominal_bayar) VALUES(?,?,?,?,?)`,'X'+(++legacyId),sid,pick([3,5,9,10]),2026,70000);
  if(rnd()<0.1)ins(`INSERT INTO pembayaran_tahunan(id,santri_id,jenis_biaya,tahun_tagihan,nominal_bayar) VALUES(?,?,?,?,?)`,'Y'+(++legacyId),sid,pick(['EHB','KESEHATAN','BANGUNAN','SERAGAM']),pick([2025,2026,2027]),100000);
  if(rnd()<0.1)ins(`INSERT INTO spp_tagihan_ditiadakan(id,santri_id,tahun,bulan,is_active) VALUES(?,?,?,?,?)`,'td-'+sid,sid,2026,pick([7,8,10,12]),rnd()<0.8?1:0);
  if(rnd()<0.15)for(const [y,m,st] of [[2026,3,'BELUM_LUNAS'],[2026,5,pick(['BELUM_LUNAS','LUNAS'])],[2026,8,'BELUM_LUNAS']])
   ins(`INSERT INTO spp_tunggakan_historis(id,santri_id,tahun,bulan,nominal_tagihan,status) VALUES(?,?,?,?,?,?)`,`th-${sid}-${m}`,sid,y,m,rnd()<0.1?null:65000,st);
 }
}

let count=0;
async function test(name,fn){await fn();count++;console.log('PASS '+name)}
function withOldHelpers(fn){
 const saved={collectibleBillingSql:legacy.collectibleBillingSql,billingReviewCount:legacy.billingReviewCount,legacyReviewSql:legacy.legacyReviewSql};
 legacy.collectibleBillingSql=oldCollectible;legacy.billingReviewCount=oldBillingReviewCount;legacy.legacyReviewSql=oldReview;
 return Promise.resolve().then(fn).finally(()=>Object.assign(legacy,saved));
}
const cases=[];
for(const currentDateOverride of ['2026-12-01','2026-10-15','2027-07-02'])
 for(const tab of ['RINGKASAN','BULANAN','TAHUNAN','USPP','TUNGGAKAN'])
  for(const f of [{},{asrama:'ASRAMA A'},{search:'Ahmad'},{status:'LUNAS'},{status:'BELUM_LUNAS'},{status:'CICILAN'},{kelas:'8B'},{itemType:'SPP'},{pageSize:0},{page:2,pageSize:20}])
   cases.push({tab,currentDateOverride,period:tab==='TUNGGAKAN'?'ALL':f.period,pageSize:50,page:1,...f});
cases.push({tab:'RINGKASAN',currentDateOverride:'2026-12-01',period:'2026-06',pageSize:50,page:1});
cases.push({tab:'BULANAN',currentDateOverride:'2026-12-01',period:'2026-10',pageSize:0,page:1,asrama:'ASRAMA B'});
cases.push({tab:'TUNGGAKAN',currentDateOverride:'2026-12-01',period:'2026-09',pageSize:0,page:1,itemType:'SPP'});

async function main(){
 buildFixture(230);
 const db=h.db;
 const nOb=db.prepare('SELECT COUNT(*) n FROM finance_obligations').get().n;
 assert(db.prepare("SELECT COUNT(*) n FROM santri WHERE status_global='aktif'").get().n>160,'fixture must span several 80-id chunks');

 await test('collectible / review predicate identical to the frozen pre-optimisation SQL for every obligation',()=>{
  const fresh=db.prepare(`SELECT o.id,${legacy.collectibleBillingSql('o')} c,(${legacy.legacyReviewSql('o')}) r FROM finance_obligations o ORDER BY o.id`).all();
  const frozen=db.prepare(`SELECT o.id,${oldCollectible('o')} c,(${oldReview('o')}) r FROM finance_obligations o ORDER BY o.id`).all();
  assert.equal(fresh.length,nOb);assert.deepEqual(fresh,frozen);
  const reviewHits=frozen.filter(x=>x.r).length,blocked=frozen.filter(x=>!x.c).length;
  assert(reviewHits>10&&reviewHits<nOb/2,`fixture must exercise review cases (got ${reviewHits})`);
  assert(blocked>reviewHits,'fixture must exercise exempt/non-billable cases too');
 });

 await test('billingReviewCount identical globally and per santri',async()=>{
  const store=h.adapter;const total=await legacy.billingReviewCount(store);
  assert.equal(total,await oldBillingReviewCount(store));assert(total>0,'fixture must have pending legacy reviews');
  for(const {id} of db.prepare('SELECT id FROM santri ORDER BY id LIMIT 60').all())
   assert.equal(await legacy.billingReviewCount(store,id),await oldBillingReviewCount(store,id),id);
 });

 await test(`getStatusPembayaranData responses identical to frozen helpers across ${cases.length} tab/filter/period cases`,async()=>{
  for(const c of cases){
   const fresh=await actions.getStatusPembayaranData(c);
   const frozen=await withOldHelpers(()=>actions.getStatusPembayaranData(c));
   assert.deepEqual(fresh,frozen,JSON.stringify(c));
  }
 });

 await test('ringkasan KPI and matrix rows identical to the old chunked (80-id) algorithm',async()=>{
  let nonTrivial=0;
  for(const c of cases.filter(c=>c.tab==='RINGKASAN'||c.tab==='TUNGGAKAN')){
   const fresh=await actions.getStatusPembayaranData(c);
   const old=await withOldHelpers(()=>oldMatrixAndKpi(c));
   assert.deepEqual(fresh.kpi,old.kpi,JSON.stringify(c));
   let list=old.enriched;const st=c.status&&c.status!=='ALL'?c.status:undefined;
   if(st)list=list.filter(i=>st==='LUNAS'?i.overallStatus==='LUNAS'&&!i.hasLegacyTunggakan:st==='BELUM_LUNAS'?i.overallStatus==='BELUM_LUNAS'||i.hasLegacyTunggakan:i.overallStatus===st);
   const p=fresh.pagination;const start=c.pageSize===0?0:(p.currentPage-1)*c.pageSize;
   assert.deepEqual(fresh.items,c.pageSize===0?list:list.slice(start,start+c.pageSize),JSON.stringify(c));
   if(old.kpi.totalTunggakanNominal>0&&old.kpi.totalLunas>0&&old.kpi.totalBelumLunas>0)nonTrivial++;
  }
  assert(nonTrivial>5,'fixture must produce non-trivial KPI values');
 });

 await test('KPI never exposes paid/collected Rupiah totals (old-module money), only percentages',async()=>{
  let nonZero=0;
  for(const c of cases.filter(c=>['BULANAN','TAHUNAN','USPP'].includes(c.tab))){
   const r=await actions.getStatusPembayaranData(c);
   const json=JSON.stringify(r.tabKpi??{});
   assert(!/sudahTerbayarNominal|paidNominal|terkumpulNominal/.test(json),JSON.stringify(c));
   const k=r.tabKpi?.bulanan??r.tabKpi?.tahunan;
   for(const p of [k?.paidPercent,r.tabKpi?.uspp?.terkumpulPercent,...(k?.itemBreakdown??[]).map(i=>i.paidPercent)])
    if(p!==undefined){assert(Number.isInteger(p)&&p>=0&&p<=100,`percent ${p}`);if(p>0)nonZero++}
   for(const i of k?.itemBreakdown??[]) if(i.paidPercent===100) assert.equal(i.remainingNominal,0,'100% only when fully paid');
  }
  assert(nonZero>0,'fixture must produce paid percentages');
 });

 await test('query count no longer grows with the number of santri (no 80-id chunk loops)',async()=>{
  const counted=async()=>{let n=0;const q=h.adapter.query,q1=h.adapter.queryOne;
   h.adapter.query=async(...a)=>{n++;return q(...a)};h.adapter.queryOne=async(...a)=>{n++;return q1(...a)};
   try{await actions.getStatusPembayaranData({tab:'RINGKASAN',pageSize:50,page:1,currentDateOverride:'2026-12-01'})}finally{h.adapter.query=q;h.adapter.queryOne=q1}
   return n};
  const small=await counted();buildFixture(600);const large=await counted();
  assert.equal(large,small,`queries: ${small} santri-kecil vs ${large} santri-besar`);assert(large<=10,`too many queries: ${large}`);
 });
 console.log(`${count} status-pembayaran perf equivalence tests passed`);
}
main().catch(e=>{console.error(e);process.exit(1)});
