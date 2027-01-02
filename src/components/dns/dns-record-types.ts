import { PHASE_1_RECORD_TYPES } from "@/lib/dns-validation";

export const dnsRecordTypes = PHASE_1_RECORD_TYPES;
export type DnsRecordType = (typeof PHASE_1_RECORD_TYPES)[number];
