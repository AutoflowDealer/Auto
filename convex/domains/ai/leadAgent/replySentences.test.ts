// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { REPLY_SENTENCES } from "./replySentences";

test("the sentence table equals docs/lead-agent/reply-sentences.md", () => {
  const markdown = readFileSync(path.join(process.cwd(), "docs/lead-agent/reply-sentences.md"), "utf8");
  // The slot-source table below it also has backticked first cells.
  const section = markdown.split("## Sentences")[1]?.split(/\r?\n## /)[0] ?? "";
  const rows = section.split(/\r?\n/).flatMap((row) => {
    const [, key, , ar, en] = row.split("|").map((cell) => cell.trim());
    return key?.startsWith("`") ? [[key.replaceAll("`", ""), { ar, en }] as const] : [];
  });
  // Both directions, and a duplicated row cannot hide behind Object.fromEntries.
  expect(rows.map(([key]) => key)).toEqual(Object.keys(REPLY_SENTENCES));
  expect(Object.fromEntries(rows)).toEqual(REPLY_SENTENCES);
});
