/**
 * Curated list of disposable / temporary email domains frequently abused for
 * automated multi-account signups and malicious DNS subdomain squatting.
 */
export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "euploading.com",
  "mailinator.com",
  "mailinator.net",
  "tempmail.com",
  "temp-mail.org",
  "temp-mail.io",
  "tmpmail.org",
  "tmpmail.net",
  "guerrillamail.com",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamail.biz",
  "guerrillamail.de",
  "guerrillamailblock.com",
  "sharklasers.com",
  "grr.la",
  "10minutemail.com",
  "10minutemail.net",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
  "getnada.com",
  "nada.email",
  "trashmail.com",
  "trashmail.net",
  "dispostable.com",
  "maildrop.cc",
  "mintemail.com",
  "mohmal.com",
  "fakeinbox.com",
  "throwawaymail.com",
  "emailondeck.com",
  "burnermail.io",
  "mailnesia.com",
  "inboxbear.com",
  "anonbox.net",
  "mytemp.email",
  "tempmailo.com",
  "mailcatch.com",
  "spamgourmet.com",
  "moakt.com",
  "dropmail.me",
  "TempInbox.com".toLowerCase(),
]);

export function extractEmailDomain(email: string): string {
  const clean = String(email || "").trim().toLowerCase();
  const at = clean.lastIndexOf("@");
  return at >= 0 ? clean.slice(at + 1) : "";
}

export function isDisposableEmail(email: string): boolean {
  const domain = extractEmailDomain(email);
  if (!domain) return false;
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  for (const blocked of DISPOSABLE_EMAIL_DOMAINS) {
    if (domain.endsWith(`.${blocked}`)) return true;
  }
  return false;
}
