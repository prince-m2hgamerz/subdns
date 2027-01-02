-- 027_create_domain_verifications.sql
-- Tracks shared root-level domain verification records (e.g. Vercel _vercel TXT and admin-moderated Netlify verified-for-netlify TXT).

CREATE TABLE IF NOT EXISTS public.domain_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subdomain_id TEXT NOT NULL REFERENCES subdomains(id) ON DELETE CASCADE,
  provider VARCHAR(32) NOT NULL CHECK (provider IN ('vercel', 'netlify')),
  status VARCHAR(32) NOT NULL CHECK (status IN ('PENDING_APPROVAL', 'ACTIVE', 'REJECTED', 'REVOKED')),
  scope_type VARCHAR(32) NOT NULL DEFAULT 'root_shared',
  record_name VARCHAR(255) NOT NULL,
  fqdn VARCHAR(255) NOT NULL,
  target_hostname VARCHAR(255) NOT NULL,
  value TEXT NOT NULL,
  cloudflare_id VARCHAR(128),
  review_note TEXT,
  reviewed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_domain_verifications_subdomain
  ON public.domain_verifications(subdomain_id);

CREATE INDEX IF NOT EXISTS idx_domain_verifications_user
  ON public.domain_verifications(user_id);

CREATE INDEX IF NOT EXISTS idx_domain_verifications_provider_status
  ON public.domain_verifications(provider, status, created_at DESC);

ALTER TABLE public.domain_verifications ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.domain_verifications FROM anon, authenticated;
