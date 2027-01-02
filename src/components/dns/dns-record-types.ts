import { ALL_RECORD_TYPES } from "@/lib/dns-validation";

export const dnsRecordTypes = ALL_RECORD_TYPES;
export type DnsRecordType = (typeof ALL_RECORD_TYPES)[number];
