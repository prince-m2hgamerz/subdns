import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const KEY_LENGTH = 32;
const FORMAT_VERSION = "v1";

/**
 * Parse ACME_ENCRYPTION_KEY (64-char hex or base64-encoded 32 bytes).
 * Fails closed when unset or malformed.
 */
export function resolveAcmeEncryptionKey(rawOverride?: string): Buffer {
  const raw = (rawOverride ?? process.env.ACME_ENCRYPTION_KEY ?? "").trim();
  if (!raw) {
    throw new Error("ACME_ENCRYPTION_KEY is not configured");
  }

  let keyBuf: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    keyBuf = Buffer.from(raw, "hex");
  } else {
    keyBuf = Buffer.from(raw, "base64");
  }

  if (keyBuf.length !== KEY_LENGTH) {
    throw new Error(
      "ACME_ENCRYPTION_KEY must be a 32-byte secret encoded as 64 hex chars or base64",
    );
  }

  return keyBuf;
}

export function isAcmeEncryptionConfigured(rawOverride?: string): boolean {
  try {
    resolveAcmeEncryptionKey(rawOverride);
    return true;
  } catch {
    return false;
  }
}

export interface AcmeEnvelopeParts {
  ciphertextB64: string;
  ivB64: string;
  authTagB64: string;
  version: number;
}

export function encryptAcmeEnvelopeParts(
  plaintext: string,
  aad?: string,
  rawKeyOverride?: string,
): AcmeEnvelopeParts {
  if (!plaintext) {
    throw new Error("Cannot encrypt empty secret");
  }
  const key = resolveAcmeEncryptionKey(rawKeyOverride);
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  if (aad) {
    cipher.setAAD(Buffer.from(aad, "utf8"));
  }
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return {
    ciphertextB64: encrypted.toString("base64"),
    ivB64: iv.toString("base64"),
    authTagB64: tag.toString("base64"),
    version: 1,
  };
}

export function decryptAcmeEnvelopeParts(
  parts: {
    ciphertextB64: string;
    ivB64: string;
    authTagB64: string;
    version?: number;
  },
  aad?: string,
  rawKeyOverride?: string,
): string {
  if (!parts.ciphertextB64 || !parts.ivB64 || !parts.authTagB64) {
    throw new Error("Encrypted secret fields are missing");
  }
  if (parts.version !== undefined && parts.version !== 1) {
    throw new Error(`Unsupported encryption key version: ${parts.version}`);
  }
  const key = resolveAcmeEncryptionKey(rawKeyOverride);
  const iv = Buffer.from(parts.ivB64, "base64");
  const tag = Buffer.from(parts.authTagB64, "base64");
  const ciphertext = Buffer.from(parts.ciphertextB64, "base64");

  if (iv.length !== IV_LENGTH || tag.length !== 16) {
    throw new Error("Malformed encrypted payload metadata");
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
  if (aad) {
    decipher.setAAD(Buffer.from(aad, "utf8"));
  }
  decipher.setAuthTag(tag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function encryptAcmeSecret(
  plaintext: string,
  aad?: string,
  rawKeyOverride?: string,
): string {
  const parts = encryptAcmeEnvelopeParts(plaintext, aad, rawKeyOverride);
  return `${FORMAT_VERSION}:${parts.ivB64}:${parts.authTagB64}:${parts.ciphertextB64}`;
}

export function decryptAcmeSecret(
  payload: string,
  aad?: string,
  rawKeyOverride?: string,
): string {
  if (!payload || typeof payload !== "string") {
    throw new Error("Encrypted payload is missing");
  }
  const parts = payload.split(":");
  if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
    throw new Error("Unsupported encrypted payload format");
  }

  const [, ivB64, tagB64, cipherB64] = parts;
  return decryptAcmeEnvelopeParts(
    { ciphertextB64: cipherB64, ivB64, authTagB64: tagB64, version: 1 },
    aad,
    rawKeyOverride,
  );
}
