import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { DealerChat } from "./DealerChat";

const api = vi.hoisted(() => ({ send: vi.fn(), confirm: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("convex/react", () => ({ useAction: () => api.send, useMutation: () => api.confirm }));

const grants = ["create:tasks", "view:tasks", "create:expenses"];
let mounted: ReturnType<typeof render>;
function chatFor(permissions = grants, voice = false, org = "org1") {
  return <LanguageProvider><DealerChat orgId={org as Id<"organizations">}
    permissions={permissions} voice={voice} owner={false} onExpenseForm={vi.fn()} /></LanguageProvider>;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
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
  const heard = vi.fn<(language: string, samples: Float32Array) => void>();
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
  const expected = new Float32Array(4 * 16000);
  expected.fill(0.1, 16000, 3 * 16000);
  expect(samples).toEqual(expected);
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
