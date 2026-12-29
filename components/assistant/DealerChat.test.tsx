import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { openExpenseAssistant, useExpenseAssistantState } from "./expenseAssistantStore";
import { DealerChat } from "./DealerChat";

const api = vi.hoisted(() => ({ send: vi.fn(), confirm: vi.fn(), push: vi.fn(), openExpense: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }));
vi.mock("convex/react", () => ({ useAction: () => api.send, useMutation: () => api.confirm }));
let mounted: ReturnType<typeof render>;
const grants = ["create:tasks", "view:tasks", "create:expenses"];
function chatFor(permissions = grants, voice = false, org = "org1", locale?: string) {
  return <LanguageProvider key={locale}><DealerChat orgId={org as Id<"organizations">}
    permissions={permissions} voice={voice} owner={false} onExpenseForm={api.openExpense} /></LanguageProvider>;
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  api.send.mockResolvedValue({ kind: "review", text: "Check Call Omar", proposalId: "p1" });
  api.confirm.mockResolvedValue({ kind: "done", text: "Saved." });
  mounted = render(chatFor());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function type(message: string) {
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: message } });
  fireEvent.keyDown(field, { key: "Enter" });
}
test("opens with a local greeting and keeps the page available beside the chat", async () => {
  const chat = await screen.findByRole("dialog");
  expect(chat.getAttribute("aria-modal")).toBe("false");
  expect(screen.getByRole("log").textContent).toContain("How can I help");
  expect(document.activeElement).toBe(screen.getByRole("textbox"));
  expect(api.send).not.toHaveBeenCalled();
});

test("an Arabic greeting and quick replies never supply a financial amount", async () => {
  vi.stubGlobal("localStorage", { getItem: () => "ar", setItem: vi.fn() });
  mounted.rerender(chatFor(["create:expenses"], false, "org1", "ar"));
  expect(screen.getByRole("log").textContent).toContain("المعرض");
  expect(screen.getByRole("log").textContent).not.toMatch(/\p{Nd}/u);
  type("مرحبا");
  expect(screen.getByRole("log").textContent).not.toMatch(/\p{Nd}/u);
  expect(api.send).not.toHaveBeenCalled();
});

test.each(["en", "ar"])("%s correction guidance never invents example amounts", async language => {
  vi.stubGlobal("localStorage", { getItem: () => language, setItem: vi.fn() });
  mounted.rerender(chatFor(["create:expenses"], false, "org1", language));
  api.send.mockResolvedValueOnce({ kind:"blocked", text:"Check the amount" });
  type(language === "ar" ? "دفعت عشرين تنظيف كاش" : "paid twenty five cleaning cash");
  await screen.findByText("Check the amount");
  const log = screen.getByRole("log");
  expect(log.textContent).toContain(language === "ar" ? "بالأرقام" : "Use digits");
  expect(log.textContent).not.toMatch(/\p{Nd}/u);
  type("help");
  expect(log.textContent).not.toMatch(/expense 35|مصروف معلق ٣٥/u);
});

test.each(["dashboard", "log"])("a delayed reply preserves focus in the %s", async target => {
  let finish!: () => void;
  const delayed = (failure: boolean) => new Promise((resolve, reject) => {
    finish = () => {
      if (failure) reject(Error("Connection lost"));
      else resolve({ kind: "done", text: "Task list ready" });
    };
  });
  const page = document.createElement("button");
  document.body.append(page);
  try {
    for (const failure of [false, true]) {
      api.send.mockImplementationOnce(() => delayed(failure));
      screen.getByRole("textbox").focus();
      type("My tasks");
      const reader = target === "log" ? screen.getByRole("log") : page;
      reader.focus();
      finish();
      await screen.findByText(failure ? /verify that request/ : "Task list ready");
      expect(document.activeElement).toBe(reader);
    }
  } finally {
    page.remove();
  }
});

test.each(["Send", "Cancel"])("%s focuses the composer before the control disables", async label => {
  const box = screen.getByRole("textbox");
  if (label === "Cancel") {
    type("My tasks");
    await screen.findByText("Check Call Omar");
    api.confirm.mockResolvedValueOnce({kind:"cancelled", text:"Cancelled."});
  } else {
    api.send.mockResolvedValueOnce({kind:"done", text:"Sent."});
    fireEvent.change(box, { target: { value: "My tasks" } });
  }
  const button = screen.getByRole("button", {name:label});
  button.focus();
  fireEvent.click(button);
  expect(document.activeElement).toBe(box);
  await screen.findByText(label === "Cancel" ? "Cancelled." : "Sent.");
  expect(document.activeElement).toBe(box);
});

test.each(["Send", "Cancel"])("%s keeps keyboard focus on failure", async label => {
  const box = screen.getByRole("textbox");
  if (label === "Cancel") {
    type("My tasks");
    await screen.findByText("Check Call Omar");
    api.confirm.mockRejectedValueOnce(Error("Offline"));
  } else {
    api.send.mockRejectedValueOnce(Error("Offline"));
    fireEvent.change(box, { target: { value: "My tasks" } });
  }
  const button = screen.getByRole("button", {name:label});
  button.focus();
  fireEvent.click(button);
  await screen.findByText(label === "Cancel" ? /Cancellation not verified/ : /verify that request/);
  expect(document.activeElement).toBe(box);
});

test("Move supersedes a previous microphone notice without losing a draft", async () => {
  type("screen");
  await screen.findByRole("dialog", { name: "Page controls" });
  fireEvent.click(screen.getByRole("button", {name:"Record"}));
  expect(screen.getByRole("status").textContent).toContain("unavailable");
  const box = screen.getByRole("textbox") as HTMLTextAreaElement;
  fireEvent.change(box, {target:{value:"draft"}});
  fireEvent.click(screen.getByRole("button", {name:"Move"}));
  expect(screen.getByRole("status").textContent).toContain("Moved to the top");
  expect(box.value).toBe("draft");
});

test("both turns remain in the conversation after a follow-up", async () => {
  api.send.mockResolvedValueOnce({ kind: "done", text: "Today’s tasks" })
    .mockResolvedValueOnce({ kind: "done", text: "Tomorrow’s tasks" });
  type("شو عندي مهام اليوم؟");
  await screen.findByText("Today’s tasks");
  type("طيب وبكرا؟");
  await screen.findByText("Tomorrow’s tasks");
  const log = screen.getByRole("log");
  expect(log.textContent).toContain("Today’s tasks");
  expect(log.textContent).toContain("شو عندي مهام اليوم؟");
  expect(log.textContent).toContain("طيب وبكرا؟");
  expect(log.textContent).toContain("Tomorrow’s tasks");
});

test("a blocked list can be edited without sending again or overwriting a draft", async () => {
  api.send.mockResolvedValueOnce({ kind: "blocked", text: "Check item 2. No items saved." });
  const request = "Paid 5 fuel cash and spent twenty on repairs";
  type(request);
  await screen.findByText("Check item 2. No items saved.");
  const edit = screen.getByRole("button", { name: "Edit message" });
  expect(screen.getByRole("log").textContent).toContain("Use digits");
  const input = screen.getByRole("textbox") as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: "Keep this" } });
  fireEvent.click(edit);
  expect(input.value).toBe("Keep this");
  fireEvent.change(input, { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Edit message" }));
  expect(input.value).toBe(request);
  expect(api.send).toHaveBeenCalledOnce();
  expect(api.confirm).not.toHaveBeenCalled();
});

test.each(["مرحبا", "Hello!"])("a greeting %s offers relevant local help without calling a provider", async greeting => {
  type(greeting);
  await screen.findByText(/Hi! What would you like/);
  expect(screen.getByRole("log").textContent).toContain("My tasks");
  expect(screen.getByRole("log").textContent).not.toContain("Available cars");
  expect(api.send).not.toHaveBeenCalled();
  expect(api.confirm).not.toHaveBeenCalled();
});

test("a list of uncertain amounts only offers to edit the original note", async () => {
  const response = "1. «Ten dinars for coffee»\n2. «Twenty dinars for repairs»\nCheck the amounts. No items saved.";
  api.send.mockResolvedValueOnce({ kind: "blocked", text: response });
  const request = "Ten dinars for coffee and twenty dinars for repairs";
  type(request);
  const edit = await screen.findByRole("button", { name: "Edit message" });
  const log = screen.getByRole("log");
  expect(log.textContent).toContain("Check the amounts");
  expect(log.textContent).not.toContain("Want to rephrase");
  fireEvent.click(edit);
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(request);
  expect(api.send).toHaveBeenCalledOnce();
  expect(api.confirm).not.toHaveBeenCalled();
});

test("unrelated messages get visible guidance without financial examples", async () => {
  api.send.mockResolvedValueOnce({ kind: "blocked", text: "Only AutoFlow requests." });
  type("Tell me a joke");
  await screen.findByText("Only AutoFlow requests.");
  expect(screen.getByRole("log").textContent).toContain("Want to rephrase");
  expect(screen.getByRole("log").textContent).not.toContain("Use digits");
});

test.each(["دفعت ٥ بنزين كاش ثم دفعت ١٠ تنظيف كاش", "paid 5 fuel cash then paid 10 cleaning cash"])(
  "a single recorded list stays editable and cannot confirm itself: %s", async transcript => {
    stubRecorder(vi.fn());
    mounted.rerender(chatFor(["create:expenses"], true));
    api.send.mockResolvedValueOnce({ status: "ready", text: transcript })
      .mockResolvedValueOnce({ kind: "review", batch: true, proposalId: "list", text: "1. Fuel\n2. Cleaning" });
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "service" } });
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    fireEvent.click(await screen.findByRole("button", { name: "Stop" }));
    await screen.findByDisplayValue(transcript);
    expect(api.send).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const confirm = await screen.findByRole("button", { name: "Confirm all" });
    expect(api.send.mock.calls[1][0].message).toBe(transcript);
    expect(screen.getByRole("log").textContent).toContain("1. Fuel\n2. Cleaning");
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(api.confirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", {name: "Edit message"})).toBeNull();
  },
);

test("empty replies give recovery guidance and preserve the request identity", async () => {
  api.send.mockResolvedValueOnce({ kind: "done", text: "  " });
  type("My tasks");
  await screen.findByText(/couldn’t verify/);
  type("My tasks");
  await screen.findByText("Check Call Omar");
  expect(api.send.mock.calls[1]).toEqual(api.send.mock.calls[0]);
});

test("resizing keeps the new review visible until a reader scrolls back", async () => {
  let resize = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback; }
    observe() {}
    disconnect() {}
  });
  api.send.mockResolvedValueOnce({kind:"review", batch:true, proposalId:"list", text:"1. Fuel · 2026-12-27"});
  type("paid five fuel cash");
  const date = await screen.findByText("2026-12-27");
  expect(date.getAttribute("dir")).toBe("ltr");
  const log = screen.getByRole("log");
  const latest = log.lastElementChild!;
  Object.defineProperty(latest, "offsetTop", { value: 430 });
  resize();
  expect(log.scrollTop).toBe(430);
  log.scrollTop = 30;
  resize();
  expect(log.scrollTop).toBe(30);
});

test("leaving page controls acknowledges the return to chat", async () => {
  type("screen");
  type("chat");
  await screen.findByText(/Back in chat/);
  expect(api.send).not.toHaveBeenCalled();
});

test.each(["Financial review", "كشف الحساب"])("authorization changes clear private chat content %s", async text => {
  api.send.mockResolvedValueOnce({kind:"review", text, proposalId:"private"});
  type("pending expense 35 fuel");
  await screen.findByText(text);
  mounted.rerender(chatFor(["view:tasks"]));
  expect(screen.queryByText(text)).toBeNull();
  type("confirm");
  expect(api.confirm).not.toHaveBeenCalled();
});
test("moving page controls reports the new position without hiding the last reply", async () => {
  type("screen");
  await screen.findByRole("dialog", { name: "Page controls" });
  const before = screen.getByRole("log").textContent;
  type("move");
  expect(screen.getByRole("status").textContent).toContain("Moved to the top");
  expect(screen.getByRole("log").textContent).toBe(before);
  type("حرّك");
  expect(screen.getByRole("status").textContent).toContain("Moved to the bottom");
  expect(api.send).not.toHaveBeenCalled();
});

test("page mode keeps the command input focused when the original dialog closes", async () => {
  const store = renderHook(() => useExpenseAssistantState());
  act(() => openExpenseAssistant());
  type("screen");
  const panel = await screen.findByRole("dialog", { name: "Page controls" });
  expect(panel.getAttribute("aria-modal")).toBe("false");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox")));
  expect(store.result.current.open).toBe(true);
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
  expect(store.result.current.open).toBe(false);
  expect(api.send).not.toHaveBeenCalled();
});
test("a repeated send cannot confirm a command, and approval is bound to the reviewed proposal", async () => {
  type("Add task Call Omar");
  const button = await screen.findByRole("button", { name: "Confirm" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", repeat: true });
  expect(api.confirm).not.toHaveBeenCalled();
  type("confirm");
  await screen.findByText("Saved.");
  expect(api.confirm).toHaveBeenCalledExactlyOnceWith({ orgId: "org1", proposalId: "p1", command: "confirm" });
  expect(api.send).toHaveBeenCalledTimes(1);
});
test("a lost confirmation retains the same proposal and hides backend details", async () => {
  api.confirm.mockRejectedValueOnce(new Error("private details"));
  type("Add task Call Omar");
  await screen.findByText("Check Call Omar");
  type("confirm");
  await screen.findByText(/couldn’t verify/);
  expect(screen.queryByText(/private details/)).toBeNull();
  type("confirm");
  await screen.findByText("Saved.");
  expect(api.confirm.mock.calls[1]).toEqual(api.confirm.mock.calls[0]);
  expect(api.send).toHaveBeenCalledOnce();
});
test("help and unknown page names are local and respect navigation permissions", () => {
  type("help");
  expect(screen.queryByText(/Add customer Ali/)).toBeNull();
  type("go to https://other.invalid/");
  expect(api.send).not.toHaveBeenCalled();
  expect(api.push).not.toHaveBeenCalled();
});
test("owner-only settings must not be reachable by a task-only employee", () => {
  type("go to settings");
  expect(api.push).not.toHaveBeenCalled();
});
test("a task-only employee can open team chat without invoking an AI action", () => {
  type("افتح رسائل الفريق");
  expect(api.push).toHaveBeenCalledExactlyOnceWith("/org1/messages");
  expect(api.send).not.toHaveBeenCalled();
});

test("a lost list response can only retry the same confirmation", async () => {
  api.send.mockResolvedValueOnce({ kind: "review", proposalId: "batch-1", text: "1. Fuel\n2. Rent", batch: true });
  api.confirm.mockRejectedValueOnce(Error("lost"));
  type("pending expense 10 fuel; pending expense 20 rent");
  const button = await screen.findByRole("button", {name: "Confirm all"});
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(api.confirm).not.toHaveBeenCalled();
  type("confirm all");
  await screen.findByText(/verify the result/);
  type("confirm all");
  await screen.findByText("Saved.");
  expect(api.send).toHaveBeenCalledOnce();
  expect(api.confirm).toHaveBeenCalledTimes(2);
  expect(api.confirm.mock.calls[0]).toEqual(api.confirm.mock.calls[1]);
  expect(api.confirm.mock.calls[1][0].proposalId).toBe("batch-1");
});

test("a lost cancellation cannot turn into an approval", async () => {
  api.send.mockResolvedValueOnce({ kind: "review", proposalId: "list", text: "Check list", batch: true });
  api.confirm.mockRejectedValueOnce(Error("lost")).mockResolvedValueOnce({kind:"cancelled", text:"List cancelled"});
  type("pending expense 10 fuel; pending expense 20 rent");
  await screen.findByText("Check list");
  fireEvent.click(screen.getByRole("button", {name:"Cancel"}));
  await screen.findByText(/Cancellation not verified/);
  type("confirm all");
  expect(api.confirm).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", {name:"Cancel"}));
  await screen.findByText("List cancelled");
  expect(api.confirm.mock.calls[0]).toEqual(api.confirm.mock.calls[1]);
});

test.each(["ألغي", "أَلْغِ", "change title to Omar"])("an uncertain %s must not offer approval", async command => {
  api.confirm.mockRejectedValueOnce(Error("lost"));
  type("add task Call Omar");
  await screen.findByText("Check Call Omar");
  type(command);
  await screen.findByText(/Retry Cancel only/);
  type("confirm");
  expect(api.confirm).toHaveBeenCalledOnce();
});

test("a lost first reply keeps the request identity until the review arrives", async () => {
  api.send.mockRejectedValueOnce(Error("lost"));
  type("add task Call Omar");
  await screen.findByText(/couldn’t verify/);
  type("add task Call Omar");
  await screen.findByText("Check Call Omar");
  expect(api.send.mock.calls[0][0].requestId).toBeTruthy();
  expect(api.send.mock.calls[1]).toEqual(api.send.mock.calls[0]);
});

test("a slow send retains its identifier until the original review arrives", async () => {
  api.send.mockResolvedValueOnce({kind:"processing",text:"Still working"});
  type("pending expense 35 fuel");
  await screen.findByText("Still working");
  type("pending expense 35 fuel");
  await screen.findByText("Check Call Omar");
  expect(api.send.mock.calls[1]).toEqual(api.send.mock.calls[0]);
});

test("a different message needs explicit abandonment while extraction is unresolved", async () => {
  api.send.mockResolvedValueOnce({kind:"processing",text:"Waiting"});
  type("pending expense 35 fuel");
  await screen.findByText("Waiting");
  fireEvent.click(screen.getByRole("button", {name:"Detailed expense form"}));
  expect(api.openExpense).not.toHaveBeenCalled();
  type("pending expense 36 fuel");
  expect(api.send).toHaveBeenCalledOnce();
  type("Cancel");
  type("pending expense 36 fuel");
  await screen.findByText("Check Call Omar");
  expect(api.send).toHaveBeenCalledTimes(2);
  expect(api.send.mock.calls[1][0].requestId).not.toBe(api.send.mock.calls[0][0].requestId);
});

test("the microphone remains discoverable without a configured speech service or local language pack", async () => {
  const record = screen.getByRole("button", { name: "Record" });
  fireEvent.click(record);
  expect(await screen.findByText(/recording is unavailable in this browser/i)).toBeTruthy();
  expect(api.send).not.toHaveBeenCalled();
  expect(screen.getByRole("textbox").hasAttribute("readonly")).toBe(false);
});

test("the mic shares the composer and dictation follows supported browser languages until overridden", () => {
  const mic = screen.getByRole("button", { name: "Record" });
  expect(screen.getByRole("textbox").parentElement).toBe(mic.parentElement);
  const language = screen.getByRole("combobox", { name: "Spoken language" }) as HTMLSelectElement;
  const prefer = (...languages: string[]) => {
    vi.stubGlobal("navigator", { languages, language: languages[0] });
    act(() => { window.dispatchEvent(new Event("languagechange")); });
  };
  prefer("fr-FR", "ar-JO", "en-GB");
  expect(language.value).toBe("ar");
  prefer("fr-FR");
  expect(language.value).toBe("en");
  fireEvent.change(language, { target: { value: "ar" } });
  prefer("en-US");
  expect(language.value).toBe("ar");
  expect(api.send).not.toHaveBeenCalled();
});

test("a recorded Arabic command on an English screen stays editable until Send", async () => {
  const nativeStart = vi.fn();
  vi.stubGlobal("SpeechRecognition", class {
    static async available() { return "available"; }
    get processLocally() { return true; }
    set processLocally(_local: boolean) { /* already local */ }
    start = nativeStart;
  });
  const release = vi.fn();
  const terminate = vi.fn();
  const transcribed = vi.fn();
  stubRecorder(release);
  vi.stubGlobal("OfflineAudioContext", class {
    async decodeAudioData() {
      return { duration: 1, getChannelData: () => new Float32Array(16000).fill(0.2) };
    }
  });
  vi.stubGlobal("Worker", class {
    onmessage?: (message: {data: unknown}) => void;
    terminate = terminate;
    postMessage({ language }: {language: string}) {
      transcribed(language);
      this.onmessage?.({ data: { kind: "ready" } });
      this.onmessage?.({ data: { kind: "result", text: "مهامي." } });
    }
  });
  const language = screen.getByRole("combobox", { name: "Spoken language" });
  vi.stubGlobal("navigator", { ...navigator, languages: ["ar-JO"] });
  act(() => { window.dispatchEvent(new Event("languagechange")); });
  fireEvent.click(screen.getByRole("button", { name: "Record" }));
  const stop = await screen.findByRole("button", { name: "Stop" });
  expect(language.hasAttribute("disabled")).toBe(true);
  vi.stubGlobal("navigator", { ...navigator, languages: ["en-US"] });
  act(() => { window.dispatchEvent(new Event("languagechange")); });
  expect(screen.getByDisplayValue("العربية")).toBe(language);
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  expect(api.send).not.toHaveBeenCalled();
  fireEvent.click(stop);
  await screen.findByDisplayValue("مهامي");
  expect(transcribed).toHaveBeenCalledExactlyOnceWith("ar");
  expect(screen.getByDisplayValue("English")).toBe(language);
  expect(nativeStart).not.toHaveBeenCalled();
  expect(release).toHaveBeenCalledOnce();
  expect(terminate).toHaveBeenCalledOnce();
  expect(api.send).not.toHaveBeenCalled();
  expect(api.confirm).not.toHaveBeenCalled();
  type("my tasks");
  await waitFor(() => expect(api.send).toHaveBeenCalledOnce());
  expect(api.send.mock.calls[0][0].message).toBe("my tasks");
});

test("a saved voice note uses the selected local language without a microphone or an upload", async () => {
  const mic = vi.fn();
  const heard = vi.fn();
  vi.stubGlobal("navigator", { ...navigator, mediaDevices: { getUserMedia: mic } });
  vi.stubGlobal("MediaRecorder", class {});
  vi.stubGlobal("OfflineAudioContext", class {
    async decodeAudioData() {
      return { duration: 2, getChannelData: () => new Float32Array(32000).fill(0.1) };
    }
  });
  vi.stubGlobal("Worker", class {
    onmessage?: (message: { data: unknown }) => void;
    postMessage({ language, samples }: { language: string; samples: Float32Array }) {
      heard(language, samples);
      this.onmessage?.({ data: { kind: "result", text: "مهامي" } });
    }
    terminate() {}
  });
  mounted.rerender(chatFor(grants, true));
  const language = screen.getByRole("combobox");
  fireEvent.change(language, { target: { value: "ar" } });
  const picker = document.querySelector<HTMLInputElement>('#assistant-audio-file');
  if (!picker) throw new Error("Missing voice note picker");
  const open = vi.spyOn(picker, "click");
  fireEvent.click(screen.getByRole("button", { name: "Use saved recording on this device" }));
  expect(open).toHaveBeenCalledOnce();
  fireEvent.change(picker, { target: { files: [new File(["test"], "note.m4a", { type: "audio/mp4" })] } });
  await screen.findByDisplayValue("مهامي");
  expect(heard).toHaveBeenCalledExactlyOnceWith("ar", expect.any(Float32Array));
  const samples: Float32Array = heard.mock.calls[0][1];
  expect(samples).toHaveLength(64000);
  expect(samples.slice(0, 16000).every(value => value === 0)).toBe(true);
  expect(samples.slice(16000, 48000).every(value => value === Math.fround(0.1))).toBe(true);
  expect(samples.slice(48000).every(value => value === 0)).toBe(true);
  fireEvent.change(picker, { target: { files: [new File(["text"], "memo.txt", { type: "text/plain" })] } });
  await screen.findByText(/Choose an audio recording/);
  expect(screen.getByDisplayValue("مهامي")).toBeTruthy();
  fireEvent.change(language, { target: { value: "service" } });
  expect(document.querySelector("#assistant-audio-file")).toBeNull();
  expect(mic).not.toHaveBeenCalled();
  expect(api.send).not.toHaveBeenCalled();
  expect(api.confirm).not.toHaveBeenCalled();
});

test("microphone denial leaves the draft intact and offers a retry", async () => {
  vi.stubGlobal("navigator", {
    ...navigator,
    mediaDevices: {getUserMedia: async () => { throw new DOMException("denied", "NotAllowedError"); }},
  });
  vi.stubGlobal("MediaRecorder", class {});
  vi.stubGlobal("OfflineAudioContext", class {});
  vi.stubGlobal("Worker", class {});
  fireEvent.change(screen.getByRole("textbox"), {target: {value: "draft"}});
  fireEvent.click(screen.getByRole("button", {name: "Record"}));
  await screen.findByText(/Allow microphone access/);
  expect(screen.getByDisplayValue("draft").hasAttribute("readonly")).toBe(false);
  expect(screen.getByRole("button", {name: "Record"}).hasAttribute("disabled")).toBe(false);
  expect(api.send).not.toHaveBeenCalled();
});

function stubRecorder(release: () => void) {
  vi.stubGlobal("navigator", {
    ...navigator,
    mediaDevices: { getUserMedia: async () => ({ getTracks: () => [{ stop: release }] }) },
  });
  vi.stubGlobal("MediaRecorder", class {
    static isTypeSupported() { return true; }
    state = "recording";
    mimeType = "audio/webm";
    ondataavailable?: (event: { data: Blob }) => void;
    onstop?: () => void;
    start() {}
    stop() {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["audio"]) });
      this.onstop?.();
    }
  });
}

test("late native discovery keeps the selected server label through Stop and both paths review spoken reads", async () => {
  let ready!: (value: string) => void;
  const discovery = new Promise<string>((resolve) => { ready = resolve; });
  let attempts = 0;
  vi.stubGlobal("SpeechRecognition", class {
    static available() { return discovery; }
    get processLocally() { return true; }
    set processLocally(_local: boolean) { /* already local */ }
    onresult?: (event: {results: {transcript: string}[][]}) => void;
    onerror?: () => void;
    start() { attempts++; }
    stop() {
      if (attempts === 1) this.onerror?.();
      else this.onresult?.({results: [[{transcript: "My tasks."}]]});
    }
    abort() {}
  });
  stubRecorder(vi.fn());
  const configure = (voice: boolean) => mounted.rerender(chatFor(["view:tasks"], voice, "org2"));
  configure(true);
  api.send.mockResolvedValueOnce({status: "ready", text: "Tasks."});
  const language = screen.getByRole("combobox", {name: "Spoken language"});
  fireEvent.change(language, {target: {value: "service"}});
  fireEvent.click(screen.getByRole("button", {name: "Record"}));
  const stop = await screen.findByRole("button", {name: "Stop"});
  await act(async () => { ready("available"); });
  expect(screen.getByDisplayValue("Server transcription")).toBe(language);
  expect(api.send).not.toHaveBeenCalled();
  fireEvent.click(stop);
  const draft = await screen.findByDisplayValue("Tasks");
  expect(api.send).toHaveBeenCalledOnce();
  expect(api.send.mock.calls[0][0].mimeType).toBe("audio/webm");
  expect(screen.getByDisplayValue("Server transcription")).toBe(language);
  configure(false);
  fireEvent.change(draft, {target: {value: ""}});
  for (const attempt of [1, 2]) {
    fireEvent.click(screen.getByRole("button", {name: "Record"}));
    if (attempt === 1) configure(true);
    expect(screen.getByDisplayValue("English")).toBe(language);
    fireEvent.click(await screen.findByRole("button", {name: "Stop"}));
    if (attempt === 1) await screen.findByText(/Couldn’t transcribe/);
  }
  await screen.findByDisplayValue("My tasks");
  expect(api.send).toHaveBeenCalledOnce();
  fireEvent.change(language, {target: {value: "service"}});
  api.send.mockResolvedValueOnce({status: "ready", text: "Tasks."});
  fireEvent.click(screen.getByRole("button", {name: "Record"}));
  fireEvent.keyDown(draft, {key: "Enter"});
  expect(api.send).toHaveBeenCalledOnce();
  fireEvent.click(await screen.findByRole("button", {name: "Stop"}));
  await screen.findByDisplayValue("My tasks Tasks.");
  expect(api.send).toHaveBeenCalledTimes(2);
  expect(api.confirm).not.toHaveBeenCalled();
});

test.each([false, true])("withdrawal invalidates conversion and consent, changed permissions = %s", async (changed) => {
  stubRecorder(vi.fn());
  let finish!: (audio: ArrayBuffer) => void;
  const pending = new Promise<ArrayBuffer>((resolve) => { finish = resolve; });
  const convert = vi.spyOn(Blob.prototype, "arrayBuffer").mockReturnValueOnce(pending);
  const renderVoice = (voice: boolean, restricted = false) => mounted.rerender(chatFor(restricted ? ["view:tasks"] : grants, voice));
  try {
    renderVoice(true);
    fireEvent.change(screen.getByRole("textbox"), {target: {value: "draft"}});
    fireEvent.change(screen.getByRole("combobox"), {target: {value: "service"}});
    fireEvent.click(screen.getByRole("button", {name: "Record"}));
    fireEvent.click(await screen.findByRole("button", {name: "Stop"}));
    expect(convert).toHaveBeenCalledOnce();
    renderVoice(false, changed);
    expect(screen.queryByText("Server transcription")).toBeNull();
    renderVoice(true);
    expect(screen.getByDisplayValue("English")).toBeTruthy();
    await act(async () => { finish(new ArrayBuffer(10)); });
    const field = screen.getByRole<HTMLTextAreaElement>("textbox");
    expect(field.value).toBe(changed ? "" : "draft");
    expect(field.readOnly).toBe(false);
    expect(api.send).not.toHaveBeenCalled();
  } finally {
    convert.mockRestore();
  }
});
