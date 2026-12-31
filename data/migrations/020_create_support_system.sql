-- Migration 020: Support tickets, messages, attachments, billing tracking columns, and extended plan configs

-- 1. Support Tickets Table
CREATE TABLE IF NOT EXISTS support_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_number TEXT UNIQUE NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'GENERAL',
  priority TEXT NOT NULL DEFAULT 'NORMAL',
  status TEXT NOT NULL DEFAULT 'OPEN',
  assigned_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  last_reply_by TEXT NOT NULL DEFAULT 'USER',
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user_id ON support_tickets(user_id);
CREATE INDEX IF NOT EXISTS idx_support_tickets_status ON support_tickets(status, last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_tickets_email ON support_tickets(contact_email);

-- 2. Support Ticket Messages Table
CREATE TABLE IF NOT EXISTS support_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sender_role TEXT NOT NULL DEFAULT 'USER',
  sender_name TEXT NOT NULL,
  message TEXT NOT NULL,
  is_internal BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_messages_ticket_id ON support_messages(ticket_id, created_at ASC);

-- 3. Support Attachments Table
CREATE TABLE IF NOT EXISTS support_attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  message_id UUID REFERENCES support_messages(id) ON DELETE CASCADE,
  uploader_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  content_base64 TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_attachments_ticket_id ON support_attachments(ticket_id);
CREATE INDEX IF NOT EXISTS idx_support_attachments_message_id ON support_attachments(message_id);

-- 4. Subscriptions Billing Lifecycle Columns
ALTER TABLE subscriptions
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS due_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS overdue_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failed_notified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS failure_reason TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

UPDATE subscriptions
SET expires_at = paid_at + INTERVAL '30 days'
WHERE paid_at IS NOT NULL AND expires_at IS NULL AND status IN ('ACTIVE', 'EXPIRED');

-- 5. Plan Configs Extended Entitlement Columns
ALTER TABLE plan_configs
  ADD COLUMN IF NOT EXISTS max_subdomains INTEGER,
  ADD COLUMN IF NOT EXISTS max_dns_records INTEGER,
  ADD COLUMN IF NOT EXISTS max_api_keys INTEGER,
  ADD COLUMN IF NOT EXISTS max_webhooks INTEGER,
  ADD COLUMN IF NOT EXISTS max_custom_domains INTEGER,
  ADD COLUMN IF NOT EXISTS max_uptime_monitors INTEGER,
  ADD COLUMN IF NOT EXISTS activity_retention_days INTEGER;

UPDATE plan_configs SET
  max_subdomains = COALESCE(max_subdomains, 5),
  max_dns_records = COALESCE(max_dns_records, 50),
  max_api_keys = COALESCE(max_api_keys, 3),
  max_webhooks = COALESCE(max_webhooks, 0),
  max_custom_domains = COALESCE(max_custom_domains, 0),
  max_uptime_monitors = COALESCE(max_uptime_monitors, 0),
  activity_retention_days = COALESCE(activity_retention_days, 7)
WHERE UPPER(plan_id) = 'BRONZE';

UPDATE plan_configs SET
  max_subdomains = COALESCE(max_subdomains, 30),
  max_dns_records = COALESCE(max_dns_records, 500),
  max_api_keys = COALESCE(max_api_keys, 10),
  max_webhooks = COALESCE(max_webhooks, 5),
  max_custom_domains = COALESCE(max_custom_domains, 3),
  max_uptime_monitors = COALESCE(max_uptime_monitors, 10),
  activity_retention_days = COALESCE(activity_retention_days, 30)
WHERE UPPER(plan_id) = 'SILVER';

UPDATE plan_configs SET
  max_subdomains = COALESCE(max_subdomains, 100),
  max_dns_records = COALESCE(max_dns_records, 2500),
  max_api_keys = COALESCE(max_api_keys, 25),
  max_webhooks = COALESCE(max_webhooks, 20),
  max_custom_domains = COALESCE(max_custom_domains, 10),
  max_uptime_monitors = COALESCE(max_uptime_monitors, 50),
  activity_retention_days = COALESCE(activity_retention_days, 90)
WHERE UPPER(plan_id) = 'GOLD';

-- Keep canonical features list aligned with actual server-side entitlements
UPDATE plan_configs
SET features = '[
  "Up to 5 subdomains",
  "50 DNS records",
  "All DNS record types",
  "Cloudflare proxy (orange cloud)",
  "Up to 3 API keys & REST API",
  "7-day activity & analytics",
  "Community support"
]'::jsonb
WHERE UPPER(plan_id) = 'BRONZE';

UPDATE plan_configs
SET features = '[
  "Up to 30 subdomains",
  "500 DNS records",
  "All DNS record types",
  "Cloudflare proxy & delegated NS",
  "Up to 3 custom domains",
  "Up to 10 uptime monitors",
  "Up to 5 webhook endpoints",
  "Up to 10 API keys & CLI access",
  "Ownership PDF certificates",
  "30-day activity & DNS analytics",
  "Email ticket support"
]'::jsonb
WHERE UPPER(plan_id) = 'SILVER';

UPDATE plan_configs
SET features = '[
  "Up to 100 subdomains",
  "2,500 DNS records",
  "All DNS record types",
  "Cloudflare proxy & delegated NS",
  "Up to 10 custom domains",
  "Up to 50 uptime monitors",
  "Up to 20 webhook endpoints",
  "Up to 25 API keys & CLI access",
  "Ownership PDF certificates",
  "90-day activity & DNS analytics",
  "Priority ticket support"
]'::jsonb
WHERE UPPER(plan_id) = 'GOLD';
