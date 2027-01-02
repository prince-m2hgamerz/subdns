-- Migration 026: Add optional comment and structured data columns to dns_records

ALTER TABLE public.dns_records
  ADD COLUMN IF NOT EXISTS comment TEXT,
  ADD COLUMN IF NOT EXISTS data JSONB;
