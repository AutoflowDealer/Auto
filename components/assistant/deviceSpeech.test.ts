import { afterEach, expect, test, vi } from "vitest";
import { deviceRecognizer, dictation, spokenCommand } from "./deviceSpeech";
const start = vi.fn();
const available = vi.fn();
class Engine {
  static available = available;
  get processLocally() {
    return this.local;
  }
  set processLocally(v: boolean) {
    this.local = v;
  }
  local = false;
  start() {
    start(this.local);
  }
  stop() {}
  abort() {}
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});
test("no fallback to a remote browser recognizer when the language is missing", async () => {
  vi.stubGlobal("SpeechRecognition", Engine);
  available.mockResolvedValue("downloadable");
  expect(await deviceRecognizer("ar-JO")).toBeNull();
  expect(available).toHaveBeenCalledWith({
    langs: ["ar-JO"],
    processLocally: true,
  });
  expect(start).not.toHaveBeenCalled();
});
test("on-device speech checks language, enforces local mode and cancels on close", async () => {
  vi.stubGlobal("SpeechRecognition", Engine);
  available.mockResolvedValue("available");
  const C = await deviceRecognizer("en-US");
  if (!C) throw Error("expected device");
  const done = vi.fn();
  const recording = dictation(C, "en-US", done);
  recording.start();
  recording.start();
  recording.cancel();
  expect(start).toHaveBeenCalledExactlyOnceWith(true);
  expect(done).not.toHaveBeenCalled();
});
test("legacy recognizers cannot start", async () => {
  vi.stubGlobal(
    "SpeechRecognition",
    class {
      static available = available;
    },
  );
  expect(await deviceRecognizer("ar-JO")).toBeNull();
  expect(available).not.toHaveBeenCalled();
});
test.each([
  ["My tasks.", "My tasks"],
  ["Show me my tasks?", "Show me my tasks"],
  ["مهامي.", "مهامي"],
  ["اعرض السيارات المتاحة؟", "اعرض السيارات المتاحة"],
  ["كم حصلنا اليوم؟", "كم حصلنا اليوم"],
  ["my tasks. write a poem", "my tasks. write a poem"],
  ["Confirm?", "Confirm?"],
  ["Add task My tasks.", "Add task My tasks."],
  ["Use number two.", "Use 2"],
  ["Fill   number   two with Sam  O.", "Fill 2 with Sam  O."],
  ["إلغاء ؟!!", "إلغاء"],
  ["cancel" + ".".repeat(950), "cancel"],
  ["Use two. Cancel", "Use two. Cancel"],
  ["اختر رقم ثلاثة.", "اختر 3"],
  ["عبّي اثنين بقيمة علي", "عبّي 2 بقيمة علي"],
  ["Fill one with One Co.", "Fill 1 with One Co."],
  ["Confirm.", "Confirm"],
  ["اعتمد؟", "اعتمد؟"],
  ["confirm. make another change", "confirm. make another change"],
  ["Complete task one.", "Complete task 1"],
  ["add task Buy two tires.", "add task Buy two tires."],
])("spoken command %s preserves employee data and never submits", (input, expected) => {
  expect(spokenCommand(input, true)).toBe(expected);
});

test("standalone punctuated list approvals retain the whole command", () => {
  for (const input of ["Confirm all", "اعتمد الكل", "تأكيد الكل", "ألغي", "أَلْغِ"]) expect(spokenCommand(input+".")).toBe(input);
});

test("a fragment inside a draft or a pending answer keeps read-like punctuation", () => {
  expect(spokenCommand("My tasks.", false)).toBe("My tasks.");
  expect(spokenCommand("مهامي.", false)).toBe("مهامي.");
});
