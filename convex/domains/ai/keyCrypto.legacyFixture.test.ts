// @vitest-environment node
import { describe, expect, test } from "vitest";
import { decryptProviderKey } from "./keyCrypto";

// SCRUM-1171 S2 (design attack A5): a ciphertext sealed by the AI key module BEFORE the ads seal was
// added must still open. The fixture was produced by the unmodified keyCrypto.ts at origin/main
// 18539cd3d (AAD = the bare provider name), so a later change to the AAD bytes breaks this test even
// if encrypt and decrypt still agree with each other.
const FIXED_MASTER = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)));
const FIXTURE = {
  ciphertext: "A0Tqmq9CqRgDwalCa9E1ADOgKM6ANMDf+FmdTnj9j4mGzkxcQ797lmby",
  iv: "E/P3AzLWbrxW53jF",
  keyVersion: 1,
};

describe("AI provider key v1 compatibility fixture", () => {
  test("a fixture sealed by the pre-ads implementation still decrypts", async () => {
    await expect(
      decryptProviderKey({ provider: "anthropic", masterKey: FIXED_MASTER, ...FIXTURE })
    ).resolves.toBe("sk-ant-fixture-FAKE-123456");
  });

  test("it is still bound to its provider name", async () => {
    await expect(
      decryptProviderKey({ provider: "openai", masterKey: FIXED_MASTER, ...FIXTURE })
    ).rejects.toThrow("could not be decrypted");
  });
});
