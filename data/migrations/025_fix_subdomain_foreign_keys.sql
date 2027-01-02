-- Migration 025: Fix subdomain foreign-key delete behavior so deleting non-suspended subdomains succeeds cleanly

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'activities_subdomain_id_fkey'
  ) THEN
    ALTER TABLE public.activities DROP CONSTRAINT activities_subdomain_id_fkey;
  END IF;
  ALTER TABLE public.activities
    ADD CONSTRAINT activities_subdomain_id_fkey
    FOREIGN KEY (subdomain_id) REFERENCES public.subdomains(id) ON DELETE SET NULL;
EXCEPTION WHEN undefined_table THEN
  NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'dns_records_subdomain_id_fkey'
  ) THEN
    ALTER TABLE public.dns_records DROP CONSTRAINT dns_records_subdomain_id_fkey;
  END IF;
  ALTER TABLE public.dns_records
    ADD CONSTRAINT dns_records_subdomain_id_fkey
    FOREIGN KEY (subdomain_id) REFERENCES public.subdomains(id) ON DELETE CASCADE;
EXCEPTION WHEN undefined_table THEN
  NULL;
END $$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'certificates_subdomain_id_fkey'
  ) THEN
    ALTER TABLE public.certificates DROP CONSTRAINT certificates_subdomain_id_fkey;
  END IF;
  ALTER TABLE public.certificates
    ADD CONSTRAINT certificates_subdomain_id_fkey
    FOREIGN KEY (subdomain_id) REFERENCES public.subdomains(id) ON DELETE CASCADE;
EXCEPTION WHEN undefined_table THEN
  NULL;
END $$;
