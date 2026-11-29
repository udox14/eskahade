-- Backfill objects from 0170_dashboard_home.sql that are missing in production.
-- 0170 was applied from an earlier draft: production has dashboard_role_widgets,
-- dashboard_user_shortcuts and their indexes, but not the shortcut state table
-- (needed to save "Atur pintasan") nor the four reporting indexes below.
-- Purely additive and idempotent: IF NOT EXISTS only, no data is changed.

CREATE TABLE IF NOT EXISTS dashboard_user_shortcut_state (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_dashboard_reconciliation_open
  ON finance_reconciliation_items(resolution_action, match_status);

CREATE INDEX IF NOT EXISTS idx_dashboard_absen_malam_date_status
  ON absen_malam_v2(tanggal, status, santri_id);

CREATE INDEX IF NOT EXISTS idx_dashboard_jadwal_hari_sesi
  ON kelas_jadwal_guru_mingguan(hari_index, sesi, kelas_id);

CREATE INDEX IF NOT EXISTS idx_dashboard_payments_fund_date
  ON finance_payments(fund_management, paid_at);
