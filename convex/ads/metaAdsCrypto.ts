/**
 * SCRUM-1171 S2: AES-256-GCM seal for the Meta ads system-user token.
 *
 * Sits beside `domains/ai/keyCrypto.ts` and does not touch it: the AI wrappers and their AAD bytes
 * (the bare provider name) stay exactly as they are, so keys sealed by the AI module still open.
 * Ads has its own master key (`META_ADS_ENCRYPTION_KEY`, base64 of 32 bytes) so the two credential
 * lifecycles rotate independently, and its own AAD (`meta-ads:v1:<orgId>`) so a ciphertext cannot be
 * moved to another org's row or into the AI table. Missing or malformed key fails closed.
 *
 * Every error is a fixed string. None carries the plaintext, key or ciphertext.
 */

export const META_ADS_KEY_VERSION = 1;

const MASTER_KEY_BYTES = 32;
const IV_BYTES = 12;
const BASE64_SHAPE = /^[A-Za-z0-9+/]+={0,2}$/;
const AAD_PREFIX = "meta-ads:v1:";

export const META_ADS_NOT_CONFIGURED = "Meta ads encryption is not configured.";
export const META_ADS_DECRYPT_FAILED = "The stored Meta ads token could not be decrypted.";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function parseMasterKey(raw: string | undefined): Uint8Array<ArrayBuffer> | null {
  const trimmed = raw?.trim();
  if (!trimmed || !BASE64_SHAPE.test(trimmed)) return null;
  try {
    const bytes = base64ToBytes(trimmed);
    return bytes.length === MASTER_KEY_BYTES ? bytes : null;
  } catch {
    return null;
  }
}

export function isMetaAdsEncryptionConfigured(masterKey: string | undefined): boolean {
  return parseMasterKey(masterKey) !== null;
}

async function importMasterKey(raw: string | undefined, usage: "encrypt" | "decrypt"): Promise<CryptoKey | null> {
  const bytes = parseMasterKey(raw);
  if (!bytes) return null;
  return await crypto.subtle.importKey("raw", bytes, { name: "AES-GCM" }, false, [usage]);
}

function toBuffer(text: string): Uint8Array<ArrayBuffer> {
  const encoded = new TextEncoder().encode(text);
  const out = new Uint8Array(new ArrayBuffer(encoded.length));
  out.set(encoded);
  return out;
}

export function metaAdsAad(orgId: string): Uint8Array<ArrayBuffer> {
  return toBuffer(`${AAD_PREFIX}${orgId}`);
}

export interface SealedMetaToken {
  ciphertext: string;
  iv: string;
  keyVersion: number;
}

export async function sealMetaAdsToken(args: {
  orgId: string;
  plaintext: string;
  masterKey: string | undefined;
}): Promise<SealedMetaToken> {
  const key = await importMasterKey(args.masterKey, "encrypt");
  if (!key) throw new Error(META_ADS_NOT_CONFIGURED);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(IV_BYTES)));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: metaAdsAad(args.orgId), tagLength: 128 },
    key,
    toBuffer(args.plaintext)
  );
  return { ciphertext: bytesToBase64(new Uint8Array(sealed)), iv: bytesToBase64(iv), keyVersion: META_ADS_KEY_VERSION };
}

/** Opens a stored token for a read of Meta. A failure is ours (config or key), never Meta's. */
export async function openStoredMetaAdsToken(args: {
  orgId: string;
  ciphertext: string;
  iv: string;
  keyVersion: number;
  masterKey: string | undefined;
}): Promise<{ kind: "ok"; token: string } | { kind: "failed"; reasonCode: "decrypt_failed" | "not_configured" }> {
  try {
    return { kind: "ok", token: await openMetaAdsToken(args) };
  } catch {
    return { kind: "failed", reasonCode: args.masterKey ? "decrypt_failed" : "not_configured" };
  }
}

export async function openMetaAdsToken(args: {
  orgId: string;
  ciphertext: string;
  iv: string;
  keyVersion: number;
  masterKey: string | undefined;
}): Promise<string> {
  try {
    if (args.keyVersion !== META_ADS_KEY_VERSION) throw new Error("unsupported key version");
    const key = await importMasterKey(args.masterKey, "decrypt");
    if (!key) throw new Error("no master key");
    const iv = base64ToBytes(args.iv);
    if (iv.length !== IV_BYTES) throw new Error("bad iv");
    const opened = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: metaAdsAad(args.orgId), tagLength: 128 },
      key,
      base64ToBytes(args.ciphertext)
    );
    return new TextDecoder().decode(opened);
  } catch {
    throw new Error(META_ADS_DECRYPT_FAILED);
  }
}
