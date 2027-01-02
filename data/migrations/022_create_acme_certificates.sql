-- Migration 022: Separate ACME TLS certificate & account tables (isolated from public PDF ownership certificates)
-- Enforces strict RLS with zero anonymous access, plus additive ACME plan quota column.

ALTER TABLE plan_configs
  ADD COLUMN IF NOT EXISTS max_acme_certificates INTEGER;

UPDATE plan_configs
SET max_acme_certificates = COALESCE(max_acme_certificates, 0)
WHERE UPPER(plan_id) = 'BRONZE';

UPDATE plan_configs
SET max_acme_certificates = COALESCE(max_acme_certificates, 5)
WHERE UPPER(plan_id) = 'SILVER';

UPDATE plan_configs
SET max_acme_certificates = COALESCE(max_acme_certificates, 25)
WHERE UPPER(plan_id) = 'GOLD';

CREATE TABLE IF NOT EXISTS public.acme_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  environment TEXT NOT NULL CHECK (environment IN ('staging', 'production')),
  directory_url TEXT NOT NULL,
  account_url TEXT,
  email TEXT NOT NULL,
  encrypted_account_key TEXT NOT NULL,
  key_iv TEXT NOT NULL,
  key_auth_tag TEXT NOT NULL,
  key_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (environment, directory_url, email)
);

CREATE TABLE IF NOT EXISTS public.acme_certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subdomain_id TEXT REFERENCES subdomains(id) ON DELETE SET NULL,
  domain TEXT NOT NULL,
  zone_id TEXT,
  common_name TEXT NOT NULL,
  san_domains TEXT[] NOT NULL DEFAULT '{}',
  environment TEXT NOT NULL DEFAULT 'staging' CHECK (environment IN ('staging', 'production')),
  status TEXT NOT NULL DEFAULT 'PENDING_CHALLENGE' CHECK (
    status IN ('PENDING_CHALLENGE', 'VERIFYING', 'ISSUED', 'RENEWING', 'EXPIRED', 'FAILED', 'REVOKED')
  ),
  acme_order_url TEXT,
  challenge_records JSONB NOT NULL DEFAULT '[]'::jsonb,
  certificate_pem TEXT,
  chain_pem TEXT,
  encrypted_private_key TEXT,
  key_iv TEXT,
  key_auth_tag TEXT,
  key_version INTEGER NOT NULL DEFAULT 1,
  serial_number TEXT,
  fingerprint_sha256 TEXT,
  issued_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  last_error TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_acme_certificates_user_id
  ON public.acme_certificates(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_acme_certificates_common_name
  ON public.acme_certificates(lower(common_name), status);

CREATE INDEX IF NOT EXISTS idx_acme_certificates_expires_at
  ON public.acme_certificates(expires_at)
  WHERE status = 'ISSUED';

-- Prevent duplicate concurrent issuance orders for the same common_name & environment
CREATE UNIQUE INDEX IF NOT EXISTS idx_acme_certificates_active_order
  ON public.acme_certificates(lower(common_name), environment)
  WHERE status IN ('PENDING_CHALLENGE', 'VERIFYING', 'RENEWING');

ALTER TABLE public.acme_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acme_certificates ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.acme_accounts FROM anon, authenticated;
REVOKE ALL ON public.acme_certificates FROM anon, authenticated;
