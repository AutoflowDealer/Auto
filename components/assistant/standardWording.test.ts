import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { eligible } from "@/convex/domains/ai/dealerLanguage";
import { ALL_PERMISSIONS } from "@/convex/utils/permissions";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { standardArabic } from "@/lib/i18n/standardArabic";
import { colloquialWords } from "@/test-utils/colloquialArabic";
import { assistantNavigation, resolvePage } from "./assistantNavigation";
import { screenCommand } from "./screenCommands";
import { STANDARD_WORDING, wordingFor } from "./standardWording";

const sources = ["DealerChat.tsx", "ChatSuggestions.tsx", "useDealerChat.ts", "useDealerVoice.ts", "screenCommands.ts"]
  .map((name) => readFileSync(join(__dirname, name), "utf8"))
  .join("\n");
const present: Readonly<Record<string, string>> = dictionaries.ar;
const standardT = (key: string) => standardArabic[key] ?? present[key] ?? key;

beforeEach(() => {
  window.history.replaceState(null, "", "/shop/tasks");
  document.body.innerHTML = '<main><button>حفظ</button><label>الاسم<input></label></main>';
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 160, 50)] as unknown as DOMRectList);
});

test("each present sentence is really in the code, and its standard form is not colloquial", () => {
  for (const [arabic, standard] of Object.entries(STANDARD_WORDING)) {
    expect(sources, arabic).toContain(`"${arabic}"`);
    expect(standard.trim(), arabic).not.toBe("");
    expect(colloquialWords(standard), standard).toEqual([]);
  }
});

test("every colloquial sentence in the assistant has a standard form", () => {
  const said = [...sources.matchAll(/"([^"\n]*[\u0621-\u064a][^"\n]*)"/gu)].map((match) => match[1]);
  expect(said.length).toBeGreaterThan(50);
  expect(said.filter((text) => colloquialWords(text).length && !(text in STANDARD_WORDING))).toEqual([]);
});

test("English and the usual Arabic are untouched", () => {
  expect(wordingFor(false, true)("You", "إنت")).toBe("You");
  expect(wordingFor(true, false)("You", "إنت")).toBe("إنت");
  expect(wordingFor(true, true)("You", "إنت")).toBe("أنت");
  expect(wordingFor(true, true)("Close", "إغلاق")).toBe("إغلاق");
});

test("the commands named in the standard help are understood", () => {
  const access = assistantNavigation("shop", ["view:tasks"], false);
  const list = screenCommand("الأزرار", access, true, undefined, true);
  expect(list.text).toBe("1. اختر · حفظ\n2. اكتب · الاسم");
  expect(screenCommand("اكتب ٢ بقيمة علي", access, true, list.listing, true).review?.value).toBe("علي");
  expect(screenCommand("اختر ١", access, true, list.listing, true).review?.subject).toBe("حفظ");
});

test("the standard question about today's tasks asks what the usual one asks", () => {
  const usual = "شو عندي مهام اليوم؟";
  expect(eligible(usual)).toEqual(["tasksToday"]);
  expect(eligible(wordingFor(true, true)("What tasks do I have today?", usual))).toEqual(["tasksToday"]);
});

test("a page is found by its standard name and by its usual Arabic name", () => {
  const access = assistantNavigation("shop", ALL_PERMISSIONS, true, standardT);
  const usual = assistantNavigation("shop", ALL_PERMISSIONS, true);
  // Named here by hand, so the test fails when the standard names are not used.
  for (const [name, href] of [["العملاء المحتملون", "/leads"], ["رسائل التواصل", "/social-inbox"]]) {
    expect(resolvePage(access, name), name).toBe(href);
    expect(resolvePage(usual, name), name).toBeUndefined();
  }
  for (const [i, page] of access.pages.entries()) {
    expect(resolvePage(access, page.ar), page.ar).toBe(page.href);
    expect(resolvePage(access, usual.pages[i].ar), usual.pages[i].ar).toBe(page.href);
  }
});
