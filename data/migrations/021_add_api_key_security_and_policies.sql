-- Migration 021: Additive API key hashing, revocation, application identification, and scoped DNS policies
-- Preserves existing plaintext keys safely during transition via SHA-256 backfill.

ALTER TABLE api_keys
  ADD COLUMN IF NOT EXISTS key_hash TEXT,
  ADD COLUMN IF NOT EXISTS key_prefix TEXT,
  ADD COLUMN IF NOT EXISTS application_name TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS dns_policy JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

-- Safe non-destructive backfill for existing raw API keys (built-in PostgreSQL sha256)
UPDATE api_keys
SET
  key_hash = encode(sha256(convert_to(key, 'UTF8')), 'hex'),
  key_prefix = COALESCE(key_prefix, left(key, 12))
WHERE key IS NOT NULL
  AND key <> ''
  AND key NOT LIKE '%...'
  AND key NOT LIKE '%__hashed_%'
  AND key_hash IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_api_keys_key_hash
  ON api_keys(key_hash)
  WHERE key_hash IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_api_keys_user_active
  ON api_keys(user_id)
  WHERE revoked_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_api_keys_application_name
  ON api_keys(user_id, application_name);
