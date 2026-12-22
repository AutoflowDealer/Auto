// @vitest-environment node
import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "vitest";
import { LOCATION_CLAUSES, REPLY_SENTENCES } from "./replySentences";

test.each(["ar", "en"] as const)("each %s location clause occurs exactly once in the location sentence", (locale) => {
  const sentence: string = REPLY_SENTENCES.location[locale];
  for (const clause of Object.values(LOCATION_CLAUSES[locale])) {
    const message = `LOCATION_CLAUSES.${locale} "${clause}" must occur exactly once in "${sentence}"`;
    expect(sentence.indexOf(clause), message).toBeGreaterThanOrEqual(0);
    expect(sentence.indexOf(clause), message).toBe(sentence.lastIndexOf(clause));
  }
});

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
