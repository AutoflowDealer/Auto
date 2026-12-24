import { describe, expect, test } from "vitest";

import { uploadedStorageId } from "./uploadedStorageId";

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

describe("uploadedStorageId", () => {
  test("returns the id of a successful upload", async () => {
    await expect(uploadedStorageId(answer({ storageId: "storage_1" }))).resolves.toBe("storage_1");
  });

  test.each([
    ["an error status", answer({ code: "BadRequest" }, 400)],
    ["an error status that carries an id", answer({ storageId: "stale" }, 500)],
    ["no storage id", answer({})],
    ["an empty storage id", answer({ storageId: "" })],
    ["a blank storage id", answer({ storageId: "   " })],
    ["a storage id that is not a string", answer({ storageId: 7 })],
    ["a null answer", answer(null)],
    ["an answer that is not JSON", new Response("<html>", { status: 200 })],
  ])("throws on %s", async (_name, response) => {
    await expect(uploadedStorageId(response)).rejects.toThrow(`Upload failed with status ${response.status}`);
  });

  test("throws the caller's own message", async () => {
    await expect(uploadedStorageId(answer({}), "Upload failed.")).rejects.toThrow(/^Upload failed\.$/);
  });
});
