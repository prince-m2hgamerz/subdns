-- Migration 024: Pre-auto-delete notification tracking & public anonymous abuse reports support

ALTER TABLE dns_records
  ADD COLUMN IF NOT EXISTS pre_delete_notified_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS reports
  ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE IF EXISTS reports
  ADD COLUMN IF NOT EXISTS reported_domain TEXT,
  ADD COLUMN IF NOT EXISTS reporter_email TEXT;
