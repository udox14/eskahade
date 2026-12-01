import type { BillingStore } from './billing-store'
import { serviceBillingBlock, serviceBillingSql } from './billing-cutover'
import { nonBillableItemSqlPredicate, nonBillableSantriSqlPredicate } from './non-billable-santri'
import { FINANCE_CUTOVER_START_ANNUAL, FINANCE_CUTOVER_START_MONTHLY } from './legacy-reader'

const LEGACY_SPP_REFERENCE_PREFIX = 'LEGACY_SPP_LOG:'
const LEGACY_ANNUAL_REFERENCE_PREFIX = 'LEGACY_PEMBAYARAN_TAHUNAN:'
const LEGACY_ANNUAL_ITEMS_SQL = `pt.jenis_biaya IN ('BANGUNAN','EHB','EKSKUL','KESEHATAN')`

const legacySppEvidence = `
 SELECT sl.santri_id,'SPP' AS item_type,printf('%04d-%02d',sl.tahun,sl.bulan) AS period,
   sl.nominal_bayar AS amount,0 AS voided,('${LEGACY_SPP_REFERENCE_PREFIX}'||sl.id) AS reference
 FROM spp_log sl`

const legacyAnnualEvidence = `
 SELECT pt.santri_id,CASE WHEN pt.jenis_biaya='BANGUNAN' THEN 'USPP' ELSE pt.jenis_biaya END,
   CASE WHEN pt.jenis_biaya='BANGUNAN' THEN 'LIFETIME'
     ELSE COALESCE(CAST(pt.tahun_tagihan AS TEXT),substr(ta.nama,1,4)) END,
   pt.nominal_bayar,CASE WHEN pt.status='VOID' THEN 1 ELSE 0 END,
   ('${LEGACY_ANNUAL_REFERENCE_PREFIX}'||pt.id)
 FROM pembayaran_tahunan pt LEFT JOIN tahun_ajaran ta ON ta.id=pt.tahun_ajaran_id
 WHERE ${LEGACY_ANNUAL_ITEMS_SQL}`

/** Authoritative legacy sources. Never infer an annual period from a payment date. */
export const legacyBillingEvidence = `${legacySppEvidence}
 UNION ALL${legacyAnnualEvidence}`

/**
 * The same evidence rows, restricted to one student inside each source.
 * SQLite does not push a correlated outer predicate into a UNION ALL subquery,
 * so without this every correlated lookup scans all of spp_log and
 * pembayaran_tahunan (D1 "overloaded" on finance pages). Callers keep their
 * own santri_id predicate; this only lets the per-source indexes be used.
 *
 * Every caller also requires be.item_type = itemExpr. Each source yields a fixed
 * item type (spp_log → 'SPP'; pembayaran_tahunan → 'USPP' for BANGUNAN, else
 * jenis_biaya), so gating each source on itemExpr only removes rows the caller
 * would reject anyway: the SPP source is skipped for non-SPP obligations and the
 * annual source probes one (santri_id, jenis_biaya) index entry instead of four.
 */
function legacyEvidenceForSantri(santriExpr: string, itemExpr: string): string {
  return `${legacySppEvidence} WHERE ${itemExpr}='SPP' AND sl.santri_id=${santriExpr}
 UNION ALL${legacyAnnualEvidence} AND pt.santri_id=${santriExpr}
   AND pt.jenis_biaya=(CASE ${itemExpr} WHEN 'USPP' THEN 'BANGUNAN' ELSE ${itemExpr} END)`
}

/**
 * True exactly when some evidence row has reference = refExpr. A reference is
 * a case-sensitive prefix plus the source primary key, so it resolves by PK
 * instead of comparing a computed string against every legacy row.
 */
function legacyEvidenceReferenceExistsSql(refExpr: string): string {
  const sppLen = LEGACY_SPP_REFERENCE_PREFIX.length
  const annualLen = LEGACY_ANNUAL_REFERENCE_PREFIX.length
  return `(EXISTS(SELECT 1 FROM spp_log sl
      WHERE substr(${refExpr},1,${sppLen})='${LEGACY_SPP_REFERENCE_PREFIX}' AND sl.id=substr(${refExpr},${sppLen + 1}))
    OR EXISTS(SELECT 1 FROM pembayaran_tahunan pt
      WHERE substr(${refExpr},1,${annualLen})='${LEGACY_ANNUAL_REFERENCE_PREFIX}' AND pt.id=substr(${refExpr},${annualLen + 1})
        AND ${LEGACY_ANNUAL_ITEMS_SQL}))`
}

/** Read existing legacy waivers; never rewrite them or manufacture a new exemption. */
export function legacyExemptSql(alias = 'o'): string {
  return `(${alias}.item_type='SPP' AND (EXISTS(SELECT 1 FROM santri bs
    WHERE bs.id=${alias}.santri_id AND COALESCE(bs.bebas_spp,0)=1)
    OR EXISTS(SELECT 1 FROM spp_tagihan_ditiadakan td WHERE td.santri_id=${alias}.santri_id
      AND printf('%04d-%02d',td.tahun,td.bulan)=${alias}.period AND td.is_active=1)))`
}

/** An unreversed legacy mirror allocation whose source legacy row was deleted. */
function legacyOrphanMirrorSql(alias = 'o'): string {
  return `EXISTS(SELECT 1 FROM finance_allocations oa JOIN finance_payments op ON op.id=oa.payment_id
      WHERE oa.obligation_id=${alias}.id AND op.source='LEGACY'
        AND oa.amount-COALESCE((SELECT SUM(ci.amount) FROM finance_correction_items ci WHERE ci.target_allocation_id=oa.id),0)>0
        AND (op.external_reference LIKE 'LEGACY_SPP_LOG:%' OR op.external_reference LIKE 'LEGACY_PEMBAYARAN_TAHUNAN:%')
        AND NOT ${legacyEvidenceReferenceExistsSql('op.external_reference')})`
}

/** A missing mirror, changed amount, ambiguous period, or unreversed void blocks collection. */
export function legacyReviewSql(alias = 'o'): string {
  return `(EXISTS (SELECT 1 FROM (${legacyEvidenceForSantri(`${alias}.santri_id`, `${alias}.item_type`)}) be
    WHERE be.santri_id=${alias}.santri_id AND be.item_type=${alias}.item_type
      AND (be.period=${alias}.period OR be.period IS NULL)
      AND (be.period IS NULL OR (be.voided=0 AND (be.amount<=0 OR
        be.amount<>COALESCE((SELECT SUM(a.amount-COALESCE((SELECT SUM(ci.amount)
          FROM finance_correction_items ci WHERE ci.target_allocation_id=a.id),0))
          FROM finance_allocations a JOIN finance_payments p ON p.id=a.payment_id
          WHERE p.channel='CASH' AND p.external_reference=be.reference AND a.obligation_id=${alias}.id),0)))
        OR (be.voided=1 AND COALESCE((SELECT SUM(a.amount-COALESCE((SELECT SUM(ci.amount)
          FROM finance_correction_items ci WHERE ci.target_allocation_id=a.id),0))
          FROM finance_allocations a JOIN finance_payments p ON p.id=a.payment_id
          WHERE p.channel='CASH' AND p.external_reference=be.reference AND a.obligation_id=${alias}.id),0)>0)))
    OR ${legacyOrphanMirrorSql(alias)})`
}

export function collectibleBillingSql(alias = 'o'): string {
  const billable = `EXISTS(SELECT 1 FROM santri bstudent WHERE bstudent.id=${alias}.santri_id
    AND ${nonBillableSantriSqlPredicate('bstudent.asrama')}
    AND (${alias}.item_type NOT IN ('UANG_MAKAN','UANG_NYUCI') OR
      ${nonBillableItemSqlPredicate('bstudent.asrama','bstudent.kategori_santri','UANG_MAKAN')}))`
  return `(NOT (${legacyReviewSql(alias)}) AND NOT ${legacyExemptSql(alias)} AND ${billable} AND ${serviceBillingSql(alias)})`
}

export function orderBillingConflictSql(): string {
  return `SELECT 1 FROM finance_order_items boi JOIN finance_obligations o ON o.id=boi.obligation_id
    WHERE boi.order_id=? AND NOT ${collectibleBillingSql('o')}`
}

export async function billingReviewCount(store: BillingStore, santriId?: string) {
  // Kedua hitungan independen (read-only) → dijalankan paralel untuk memangkas waktu tunggu.
  const [row, orphan] = await Promise.all([store.queryOne<{ count: number }>(`SELECT COUNT(*) count FROM (${legacyBillingEvidence}) be
    JOIN santri bs ON bs.id=be.santri_id
    LEFT JOIN finance_obligations o ON o.santri_id=be.santri_id AND o.item_type=be.item_type AND o.period=be.period
    WHERE bs.status_global='aktif' AND ${nonBillableSantriSqlPredicate('bs.asrama')}
      ${santriId ? 'AND be.santri_id=?' : ''}
      AND (be.period IS NULL OR be.period='LIFETIME' OR (length(be.period)=7 AND be.period>='${FINANCE_CUTOVER_START_MONTHLY}')
        OR (length(be.period)=4 AND CAST(be.period AS INTEGER)>=${FINANCE_CUTOVER_START_ANNUAL}))
      AND ((be.voided=0 AND o.id IS NULL) OR (o.id IS NOT NULL AND ${legacyReviewSql('o')}))`,santriId ? [santriId] : []),
  // Because the second query requires NOT EXISTS matching legacy evidence, the first branch of
  // legacyReviewSql (which requires EXISTS matching legacy evidence) is always false here;
  // evaluating only legacyOrphanMirrorSql is logically identical and avoids ~270k wasted row reads.
  store.queryOne<{ count: number }>(`SELECT COUNT(*) count FROM finance_obligations o
    JOIN santri bs ON bs.id=o.santri_id WHERE bs.status_global='aktif'
    AND ${nonBillableSantriSqlPredicate('bs.asrama')} ${santriId ? 'AND o.santri_id=?' : ''}
    AND ${legacyOrphanMirrorSql('o')} AND NOT EXISTS(SELECT 1 FROM (${legacyEvidenceForSantri('o.santri_id', 'o.item_type')}) be
      WHERE be.santri_id=o.santri_id AND be.item_type=o.item_type AND (be.period=o.period OR be.period IS NULL))`,santriId ? [santriId] : [])])
  return (row?.count ?? 0) + (orphan?.count ?? 0)
}

export async function assertBillingCollectible(store: BillingStore, obligationId: string): Promise<void> {
  const row = await store.queryOne<{ review: number; exempted: number; item_type: string; period: string }>(
    `SELECT o.item_type,o.period,(${legacyReviewSql('o')}) AS review,${legacyExemptSql('o')} AS exempted FROM finance_obligations o WHERE o.id=?`, [obligationId])
  if (!row) throw new Error('Tagihan tidak ditemukan.')
  const cutoverBlock = await serviceBillingBlock(store,row.item_type,row.period)
  if (cutoverBlock) throw new Error(cutoverBlock)
  if (row.review) throw new Error('Perlu Pemeriksaan: pembayaran modul lama untuk tagihan ini belum sesuai. Pembayaran ulang ditahan.')
  if (row.exempted) throw new Error('Tagihan SPP ini dibebaskan/ditiadakan pada pengaturan existing.')
}
