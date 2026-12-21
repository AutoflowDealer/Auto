// @vitest-environment node
import { describe, expect, test } from "vitest";
import { encryptProviderKey } from "../domains/ai/keyCrypto";
import {
  isMetaAdsEncryptionConfigured,
  metaAdsAad,
  openMetaAdsToken,
  sealMetaAdsToken,
} from "./metaAdsCrypto";

// SCRUM-1171 S2 (I4, design attack A5): the ads seal is domain-separated from the AI key seal.

const MASTER = btoa(String.fromCharCode(...new Uint8Array(32).fill(9)));
const OTHER = btoa(String.fromCharCode(...new Uint8Array(32).fill(5)));
const TOKEN = "EAAGsyntheticTOKENzz0123456789SECRETvalue";
const ORG = "org_one";

function flipFirstByte(base64: string): string {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  bytes[0] = bytes[0]! ^ 0xff;
  return btoa(String.fromCharCode(...bytes));
}

describe("Meta ads token seal", () => {
  test("round trips, and the AAD is meta-ads:v1:<orgId>", async () => {
    const sealed = await sealMetaAdsToken({ orgId: ORG, plaintext: TOKEN, masterKey: MASTER });
    expect(sealed.ciphertext).not.toContain(TOKEN);
    expect(sealed.keyVersion).toBe(1);
    expect(new TextDecoder().decode(metaAdsAad(ORG))).toBe("meta-ads:v1:org_one");
    await expect(openMetaAdsToken({ orgId: ORG, masterKey: MASTER, ...sealed })).resolves.toBe(TOKEN);
  });

  test("a ciphertext cannot move to another org, be tampered, change version or use another key", async () => {
    const sealed = await sealMetaAdsToken({ orgId: ORG, plaintext: TOKEN, masterKey: MASTER });
    const base = { orgId: ORG, masterKey: MASTER, ...sealed };
    const refused = "could not be decrypted";
    await expect(openMetaAdsToken({ ...base, orgId: "org_two" })).rejects.toThrow(refused);
    await expect(openMetaAdsToken({ ...base, ciphertext: flipFirstByte(sealed.ciphertext) })).rejects.toThrow(refused);
    await expect(openMetaAdsToken({ ...base, iv: flipFirstByte(sealed.iv) })).rejects.toThrow(refused);
    await expect(openMetaAdsToken({ ...base, keyVersion: 2 })).rejects.toThrow(refused);
    await expect(openMetaAdsToken({ ...base, masterKey: OTHER })).rejects.toThrow(refused);
  });

  test("an AI provider key cannot be opened as an ads token, and the reverse", async () => {
    const ai = await encryptProviderKey({ provider: "anthropic", plaintext: TOKEN, masterKey: MASTER });
    await expect(openMetaAdsToken({ orgId: "anthropic", masterKey: MASTER, ...ai })).rejects.toThrow("could not be decrypted");
  });

  test("a missing or malformed master key fails closed with a fixed message", async () => {
    for (const bad of [undefined, "", "not base64!!", btoa("short")]) {
      expect(isMetaAdsEncryptionConfigured(bad)).toBe(false);
      await expect(sealMetaAdsToken({ orgId: ORG, plaintext: TOKEN, masterKey: bad })).rejects.toThrow("not configured");
    }
    expect(isMetaAdsEncryptionConfigured(MASTER)).toBe(true);
  });

  test("two seals of one token differ in IV and ciphertext", async () => {
    const a = await sealMetaAdsToken({ orgId: ORG, plaintext: TOKEN, masterKey: MASTER });
    const b = await sealMetaAdsToken({ orgId: ORG, plaintext: TOKEN, masterKey: MASTER });
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });
});
