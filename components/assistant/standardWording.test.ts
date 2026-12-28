import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { beforeEach, expect, test, vi } from "vitest";
import { assistantIntent } from "@/convex/domains/ai/assistantScope";
import { eligible } from "@/convex/domains/ai/dealerLanguage";
import { ALL_PERMISSIONS } from "@/convex/utils/permissions";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { standardArabic } from "@/lib/i18n/standardArabic";
import { colloquialWords } from "@/test-utils/colloquialArabic";
import { assistantNavigation, resolvePage } from "./assistantNavigation";
import { screenCommand } from "./screenCommands";
import { STANDARD_WORDING, wordingFor } from "./standardWording";

/** Every Arabic text written in the assistant's own files, whichever quotes it has. */
function arabicTexts() {
  const files = readdirSync(__dirname).filter((name) => /(?<!\.test)\.tsx?$/u.test(name) && name !== "standardWording.ts");
  const texts: string[] = [];
  for (const name of files) {
    const collect = (node: ts.Node) => {
      if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node) || ts.isJsxText(node)) {
        if (/[\u0621-\u064a]/u.test(node.text)) texts.push(node.text);
      }
      ts.forEachChild(node, collect);
    };
    collect(ts.createSourceFile(name, readFileSync(join(__dirname, name), "utf8"), ts.ScriptTarget.Latest));
  }
  return texts;
}
const said = arabicTexts();
const present: Readonly<Record<string, string>> = dictionaries.ar;
const standardT = (key: string) => standardArabic[key] ?? present[key] ?? key;

beforeEach(() => {
  window.history.replaceState(null, "", "/shop/tasks");
  document.body.innerHTML = '<main><button>حفظ</button><label>الاسم<input></label></main>';
  vi.spyOn(HTMLElement.prototype, "getClientRects").mockReturnValue([new DOMRect(0, 0, 160, 50)] as unknown as DOMRectList);
});

test("each present sentence is really in the code, and its standard form is not colloquial", () => {
  for (const [arabic, standard] of Object.entries(STANDARD_WORDING)) {
    expect(said).toContain(arabic);
    expect(standard.trim(), arabic).not.toBe("");
    expect(colloquialWords(standard), standard).toEqual([]);
  }
});

test("every colloquial sentence in the assistant has a standard form", () => {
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

test.each([
  ["ذكرني أتصل بعمر بكرة", "task"],
  ["جهز عرض سعر كاش لعلي", "quote"],
])("the standard form of the example «%s» starts the same kind of request", (usual, kind) => {
  const standard = wordingFor(true, true)("", usual);
  expect(standard).not.toBe(usual);
  expect([assistantIntent(usual), assistantIntent(standard)]).toEqual([kind, kind]);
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
