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
test("a new command after a lost single confirmation shows the original outcome and clears the review", async () => {
  const text = "The original request was saved. I didn’t apply the new message or cancel it.";
  api.confirm.mockRejectedValueOnce(new Error("lost reply")).mockResolvedValueOnce({kind:"blocked",text});
  type("Add task Call Omar");
  await screen.findByText("Check Call Omar");
  type("confirm");
  await screen.findByText(/couldn’t verify/);
  type("cancel");
  await screen.findByText(text);
  expect(api.confirm.mock.calls[1]?.[0]).toMatchObject({proposalId:"p1",command:"cancel"});
  expect(screen.queryByText("Saved.")).toBeNull();
  type("Add task Call Ali");
  await waitFor(() => expect(api.send).toHaveBeenCalledTimes(2));
  expect(api.confirm).toHaveBeenCalledTimes(2);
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
