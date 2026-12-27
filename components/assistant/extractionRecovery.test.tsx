// @vitest-environment jsdom
import { cleanup, render, fireEvent, within, act } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { setup } from "../../test-utils/dealerAssistantFixture";
import { anthropicMessage } from "../../test-utils/aiDraftsFixture";
import { api } from "../../convex/_generated/api";
import { DealerChat } from "./DealerChat";

// jsdom is a browser environment. Replace the external provider SDK only.
// The Node retry suite separately exercises its HTTP boundary.
const provider = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class FakeProvider { messages = {create: provider}; },
}));
const send = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("convex/react", () => ({useAction: () => send, useMutation: () => vi.fn()}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale:"en", isRtl:false, t:(s:string) => s }),
}));
afterEach(() => { cleanup(); provider.mockReset(); send.mockReset(); vi.unstubAllGlobals(); });

test.each(["typed","spoken"])("%s extraction after live permission loss and recovery calls the provider once", async mode => {
  vi.stubGlobal("crypto",webcrypto);
  const {caller,t,role,orgId} = await setup({},["create:expenses"]);
  provider.mockImplementation(async () => {
    await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
    return anthropicMessage(JSON.stringify({title:"fuel",amount:35,category:"TRANSPORT",payment:"PENDING"})).json();
  });
  send.mockImplementation(args=>caller.action(api.dealerAssistant.send,args));
  let transcript = "";
  class LocalRecognition {
    static available = async () => "available";
    private local = false;
    set processLocally(value: boolean) { this.local = value; }
    get processLocally() { return this.local; }
    onresult?: (event: { results: { transcript: string }[][] }) => void;
    start() {
      if (!this.local) throw Error("Remote speech is prohibited");
      this.onresult?.({ results: [[{ transcript }]] });
    }
    abort() {}
  }
  vi.stubGlobal("SpeechRecognition", LocalRecognition);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const chat = (allowed:boolean) => <DealerChat orgId={orgId} permissions={allowed?["create:expenses"]:[]}
    owner={false} voice={false} onExpenseForm={vi.fn()} />;
  const view=render(chat(true));
  async function enter(message: string) {
    await act(async () => {});
    const box = document.querySelector<HTMLTextAreaElement>("[data-autoflow-chat] textarea");
    if (!box) throw Error("Chat not open");
    if (mode === "spoken") {
      transcript = message;
      const panel = box.closest<HTMLElement>("[data-autoflow-chat]")!;
      fireEvent.click(within(panel).getByRole("button", { name: "Record" }));
    } else fireEvent.change(box, { target: { value: message } });
    expect(box.value).toBe(message);
    const index = send.mock.calls.length;
    await act(async () => {
      fireEvent.keyDown(box, { key: "Enter" });
      expect(send).toHaveBeenCalledTimes(index + 1);
      await send.mock.results[index].value;
    });
  }
  const message = "pending expense 35 fuel";
  await enter(message);
  expect(within(document.body).getByText(/Request unverified/)).toBeTruthy();
  view.rerender(chat(false));
  expect(document.body.textContent).not.toContain(message);
  await t.run(ctx=>ctx.db.patch(role,{permissions:["create:expenses"]}));
  view.rerender(chat(true));
  await enter(message);
  expect(within(document.body).getByText(/Unpaid expense · no payment/)).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(2);
  expect(send.mock.calls[0][0].requestId).not.toBe(send.mock.calls[1][0].requestId);
  expect(provider).toHaveBeenCalledOnce();
});
