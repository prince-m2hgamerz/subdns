-- Migration 023: Track explicit SubDNS DNS record ownership, heartbeats, and expiry leases

ALTER TABLE dns_records
  ADD COLUMN IF NOT EXISTS managed_by_subdns BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS adopted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS stale_warn_days INTEGER,
  ADD COLUMN IF NOT EXISTS auto_delete_stale BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS stale_notified_at TIMESTAMPTZ;

UPDATE dns_records
SET last_seen_at = COALESCE(created_at, now())
WHERE last_seen_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_dns_records_last_seen
  ON dns_records(last_seen_at);

CREATE INDEX IF NOT EXISTS idx_dns_records_lease_expires
  ON dns_records(lease_expires_at)
  WHERE lease_expires_at IS NOT NULL;
