import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { customerRefusal } from "./customerRefusal";

const server = ["customers.ts", "utils/openingRefundAuthority.ts"]
  .map((file) => readFileSync(path.join(import.meta.dirname, "../../convex", file), "utf8"))
  .join("\n");
const key = (words: string) => customerRefusal(new Error(words), (name) => name);

// The server gives these reasons without a code, so its own source is checked for the words.
test.each([
  ["A customer with phone ", "A customer with phone 0790000001 already exists", "FolkNoSamePhone"],
  ["A customer with email ", "A customer with email a@example.test already exists", "FolkNoSameEmail"],
  ["associated leads", "Cannot delete this customer — they have associated leads. Delete the leads first.", "FolkNoLeads"],
  ["associated sales records", "Cannot delete this customer — they have associated sales records.", "FolkNoSales"],
  ["held opening deposits", "Settle the customer's held opening deposits before deleting the customer.", "FolkNoDeposit"],
  ["Customer not found", "Customer not found", "FolkNoGone"],
])("%s is still what the server says, and has plain words", (words, said, expected) => {
  expect(server).toContain(words);
  expect(key(said)).toBe(expected);
});

test("a reason that is not known is not shown raw", () => {
  expect(key("Rate limit exceeded: too many")).toBe("FolkNoTooFast");
  expect(key("index by_org_deleted_phone is broken")).toBe("FolkNoOther");
});
