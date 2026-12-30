CREATE TABLE IF NOT EXISTS site_stats (
  id TEXT PRIMARY KEY,
  subdomains_created BIGINT NOT NULL DEFAULT 0,
  dns_records_managed BIGINT NOT NULL DEFAULT 0,
  active_users BIGINT NOT NULL DEFAULT 0,
  website_visits BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO site_stats (id, subdomains_created, dns_records_managed, active_users, website_visits, updated_at)
VALUES ('global', 0, 0, 0, 0, NOW())
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION increment_website_visits()
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  new_count BIGINT;
BEGIN
  INSERT INTO site_stats (id, website_visits, updated_at)
  VALUES ('global', 1, NOW())
  ON CONFLICT (id)
  DO UPDATE SET
    website_visits = site_stats.website_visits + 1,
    updated_at = NOW()
  RETURNING website_visits INTO new_count;

  RETURN new_count;
END;
$$;
