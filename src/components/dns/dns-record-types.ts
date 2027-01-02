import { PUBLIC_RECORD_TYPES } from "@/lib/dns-validation";

export const dnsRecordTypes = PUBLIC_RECORD_TYPES;
export type DnsRecordType = (typeof PUBLIC_RECORD_TYPES)[number];
