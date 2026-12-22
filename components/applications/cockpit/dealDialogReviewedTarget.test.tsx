/**
 * SCRUM-974 - a deal dialog acts on what the operator reviewed when it opened, never on what arrived since.
 * Cheque return, cheque face attestation, and taking back the payment to the finance company.
 */
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { buildDealDisbursementPresentation, useDealDisbursementActions } from "./useDealDisbursementActions";
import { useDealForwardActions } from "./useDealForwardActions";
import { useExpectedPaymentActions } from "./useExpectedPaymentActions";
import { FcChequePanel } from "./FcChequePanel";

type Args = Record<string, unknown>;
const mocks = vi.hoisted(() => ({
  send: vi.fn<(name: string, args: Record<string, unknown>) => Promise<void>>(async () => {}),
  toastError: vi.fn(),
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) => (args: Args) => mocks.send(getFunctionName(ref), args),
    useQuery: () => undefined,
  };
});
vi.mock("@/components/ui/sonner", () => ({ toast: { error: mocks.toastError, success: vi.fn() } }));

const t = (key: string) => key;
const track = (async (run: () => Promise<unknown>) => run()) as never;
const sentTo = (name: string) => mocks.send.mock.calls.filter(([called]) => called === name).map(([, args]) => args);
const notices = () => mocks.toastError.mock.calls.map(([message]) => message);
/** A request whose answer the test decides, and when. */
function pending() {
  let settle!: { resolve: () => void; reject: (error: unknown) => void };
  mocks.send.mockImplementationOnce(() => new Promise<void>((resolve, reject) => { settle = { resolve, reject }; }));
  return () => settle;
}
const lost = new Error("connection lost");

beforeEach(() => {
  mocks.send.mockReset();
  mocks.send.mockImplementation(async () => {});
  mocks.toastError.mockReset();
});
afterEach(cleanup);

describe("cheque returned by bank", () => {
  type Live = { chequeId: string | null; version?: number; applicationId?: string; loading?: boolean };
  const A: Live = { chequeId: "cheque-A" };
  function mount() {
    const view = renderHook(
      ({ chequeId, version = 1, applicationId = "app", loading }: Live) => {
        const deal = loading
          ? undefined
          : ({ disbursementReturn: { mayReturn: chequeId !== null, chequeId }, forward: { transferConfirmed: true } } as never);
        const actions = useDealDisbursementActions({
          orgId: "org" as never, applicationId: applicationId as never, deal, version,
          canConfirmFinanceDisbursement: true, trackRecorded: track, t,
        });
        const shown = buildDealDisbursementPresentation({
          deal, app: undefined, disbursementActions: actions, forward: undefined as never,
          economicsFactor: 1000, expectedDisbursementLabel: "", expectedDisbursementMinor: 1, formatEconomics: String, t,
        }).chequeReturn;
        return { shown, state: actions.chequeReturn };
      },
      { initialProps: A },
    );
    const open = () => act(() => view.result.current.shown!.onOpen());
    const submit = async (reason = "insufficient funds") => {
      await act(async () => { void view.result.current.shown?.onConfirm(reason); });
    };
    const sent = () => sentTo("applications:returnFinanceDisbursementCheque");
    return { ...view, open, submit, sent };
  }

  test("the reviewed cheque is what gets sent", async () => {
    const d = mount();
    d.open();
    await d.submit();
    expect(d.sent()).toMatchObject([{ chequeId: "cheque-A", returnReason: "insufficient funds" }]);
    expect(d.result.current.state.open).toBe(false);
    expect(notices()).toEqual([]);
  });

  test.each([
    ["a replacement cleared", { chequeId: "cheque-B" }],
    ["the cheque is no longer returnable", { chequeId: null }],
    ["the disbursement version moved", { chequeId: "cheque-A", version: 2 }],
  ])("%s while the dialog was open: it closes, says so, and sends nothing", async (_name, live) => {
    const d = mount();
    d.open();
    d.rerender(live);
    expect(d.result.current.state.open).toBe(false);
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
    await d.submit();
    expect(d.sent()).toEqual([]);
  });

  test("reopening reviews and sends the replacement", async () => {
    const d = mount();
    d.open();
    d.rerender({ chequeId: "cheque-B" });
    d.open();
    await d.submit();
    expect(d.sent()).toMatchObject([{ chequeId: "cheque-B" }]);
  });

  test("a reload or a switch to another deal is not reported as a change", () => {
    const d = mount();
    d.open();
    d.rerender({ chequeId: "cheque-A", loading: true });
    expect(d.result.current.state.open).toBe(true);
    d.rerender({ chequeId: "cheque-B", applicationId: "other" });
    expect(d.result.current.state.open).toBe(false);
    expect(notices()).toEqual([]);
  });

  test("our own return moving the cheque is not reported as someone else's change", async () => {
    const d = mount();
    d.open();
    const answer = pending();
    await d.submit();
    d.rerender({ chequeId: null });
    await act(async () => answer().resolve());
    expect(d.result.current.state.open).toBe(false);
    expect(notices()).toEqual([]);
  });

  test("a retry after a lost response is the same command on the same cheque", async () => {
    const d = mount();
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    await d.submit();
    const [first, second] = d.sent();
    expect(second).toEqual(first);
    expect(first.chequeId).toBe("cheque-A");
  });

  test("a lost response followed by a change says the outcome is unknown", async () => {
    const d = mount();
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    mocks.toastError.mockReset();
    d.rerender({ chequeId: null });
    expect(notices()).toEqual(["DealDialogTargetChangedOutcomeUnknown"]);
  });

  test("a refusal followed by a change does not claim an unknown outcome", async () => {
    const d = mount();
    d.open();
    mocks.send.mockRejectedValueOnce(new ConvexError("refused"));
    await d.submit();
    mocks.toastError.mockReset();
    d.rerender({ chequeId: "cheque-B" });
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
  });

  test.each([
    ["success", (answer: { resolve: () => void }) => answer.resolve()],
    ["refusal", (answer: { reject: (error: unknown) => void }) => answer.reject(new ConvexError("refused"))],
  ])("a late %s from a dismissed dialog leaves the reopened one and its key alone", async (_name, settle) => {
    const d = mount();
    d.open();
    const old = pending();
    await d.submit();
    act(() => d.result.current.state.onClose());
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    await act(async () => settle(old()));
    expect(d.result.current.state.open).toBe(true);
    await d.submit();
    const [, second, third] = d.sent();
    expect(third.idempotencyKey).toBe(second.idempotencyKey);
  });
});

describe("attest the cheque face", () => {
  function mount() {
    function Harness({ chequeId }: Readonly<{ chequeId: string | null }>) {
      const { cheque } = useExpectedPaymentActions({
        orgId: "org" as never, applicationId: "app" as never, chequeAllowed: true, trackRecorded: track, t,
      });
      return (
        <FcChequePanel
          canManage canRegisterPayment={false} needsCorrection={false} chequeFaceAttested={false}
          chequeFaceUnrecorded={chequeId !== null} unattestedChequeId={chequeId} expectedPaymentCorrectable={false}
          chequePaymentRegistered={false} needsReRegistration={false} t={t}
          onAttest={cheque.onAttest} onCorrect={cheque.onCorrect} onRegister={() => {}}
        />
      );
    }
    const view = render(<Harness chequeId="cheque-A" />);
    const open = () => {
      fireEvent.click(screen.getByRole("button", { name: "FcAttestChequeFace" }));
      fireEvent.change(document.querySelector("#fc-face")!, { target: { value: "12500" } });
      fireEvent.change(document.querySelector("#fc-note")!, { target: { value: "read from the cheque" } });
    };
    const submit = async () => {
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Confirm" })); });
    };
    return {
      open, submit,
      show: (chequeId: string | null) => view.rerender(<Harness chequeId={chequeId} />),
      sent: () => sentTo("applications:attestChequeFace"),
    };
  }

  test("the face is recorded on the reviewed cheque", async () => {
    const d = mount();
    d.open();
    await d.submit();
    expect(d.sent()).toMatchObject([{ chequeId: "cheque-A", faceAmount: "12500" }]);
    expect(notices()).toEqual([]);
  });

  test.each([["cheque-B"], [null]])("the live cheque becomes %s: the dialog closes, says so, and sends nothing", (next) => {
    const d = mount();
    d.open();
    d.show(next);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
    expect(d.sent()).toEqual([]);
  });

  test("reopening starts empty and records on the replacement", async () => {
    const d = mount();
    d.open();
    d.show("cheque-B");
    fireEvent.click(screen.getByRole("button", { name: "FcAttestChequeFace" }));
    expect((document.querySelector("#fc-face") as HTMLInputElement).value).toBe("");
    fireEvent.change(document.querySelector("#fc-face")!, { target: { value: "9000" } });
    fireEvent.change(document.querySelector("#fc-note")!, { target: { value: "read" } });
    await d.submit();
    expect(d.sent()).toMatchObject([{ chequeId: "cheque-B", faceAmount: "9000" }]);
  });

  test("our own attestation clearing the cheque is not reported as a change", async () => {
    const d = mount();
    d.open();
    const answer = pending();
    await d.submit();
    d.show(null);
    await act(async () => answer().resolve());
    expect(notices()).toEqual([]);
  });

  test("a lost response followed by a change says the outcome is unknown", async () => {
    const d = mount();
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    d.show(null);
    expect(notices()).toEqual(["DealDialogTargetChangedOutcomeUnknown"]);
  });
});

describe("take back the payment to the finance company", () => {
  type Live = { forwardId: string; transferConfirmed?: boolean; applicationId?: string; loading?: boolean };
  const A: Live = { forwardId: "forward-A" };
  function mount() {
    const commandId = { for: (intent: string) => intent, retire: () => {} };
    const view = renderHook(
      ({ forwardId, transferConfirmed = false, applicationId = "app", loading }: Live) =>
        useDealForwardActions({
          orgId: "org" as never, applicationId: applicationId as never, commandId,
          deal: loading ? undefined : ({ forward: { planV2: true, mayRecord: true, applies: true, state: "SETTLED", onBooksForwardId: forwardId, transferConfirmed } } as never),
          preFinalizeForward: undefined, economicsCurrencyCode: "JOD", canConfirmFinanceDisbursement: true,
          canViewFinance: true, unwindBars: false, formatEconomics: String, t,
        }),
      { initialProps: A },
    );
    const open = (kind: "VOID" | "RETURNED" = "VOID") => act(() => view.result.current.correction!.onOpen(kind));
    const submit = async () => {
      await act(async () => { void view.result.current.correction?.onConfirm("wrong payment"); });
    };
    const shown = () => view.result.current.correction?.open ?? null;
    return { ...view, open, submit, shown };
  }
  const voided = () => sentTo("financeCompanyForward:reverseFinanceCompanyForward");

  test("the reviewed payment is what gets voided", async () => {
    const d = mount();
    d.open();
    await d.submit();
    expect(voided()).toMatchObject([{ forwardId: "forward-A" }]);
    expect(d.shown()).toBeNull();
    expect(notices()).toEqual([]);
  });

  test("a replacement payment recorded while the dialog was open: it closes, says so, and sends nothing", async () => {
    const d = mount();
    d.open();
    d.rerender({ forwardId: "forward-B" });
    expect(d.shown()).toBeNull();
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
    await d.submit();
    expect(voided()).toEqual([]);
  });

  test("a transfer confirmed under an open void names what to do instead", () => {
    const d = mount();
    d.open("VOID");
    d.rerender({ forwardId: "forward-A", transferConfirmed: true });
    expect(d.shown()).toBeNull();
    expect(notices()).toEqual(["ForwardVoidAfterTransfer"]);
  });

  test("a transfer confirmed under an open report-returned changes nothing", async () => {
    const d = mount();
    d.open("RETURNED");
    d.rerender({ forwardId: "forward-A", transferConfirmed: true });
    expect(d.shown()).toBe("RETURNED");
    await d.submit();
    expect(sentTo("financeCompanyForward:reportFinanceCompanyForwardReturned")).toMatchObject([{ forwardId: "forward-A" }]);
  });

  test("a reload or a switch to another deal is not reported as a change", () => {
    const d = mount();
    d.open();
    d.rerender({ forwardId: "forward-A", loading: true });
    d.rerender(A);
    expect(d.shown()).toBe("VOID");
    d.rerender({ forwardId: "forward-B", applicationId: "other" });
    expect(d.shown()).toBeNull();
    expect(notices()).toEqual([]);
  });

  test("our own correction moving the payment is not reported as someone else's change", async () => {
    const d = mount();
    d.open();
    const answer = pending();
    await d.submit();
    d.rerender({ forwardId: "forward-B" });
    await act(async () => answer().resolve());
    expect(notices()).toEqual([]);
  });

  test("a retry after a lost response is the same command; a later change says the outcome is unknown", async () => {
    const d = mount();
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    const [first, second] = voided();
    expect(second).toEqual(first);
    mocks.toastError.mockReset();
    d.rerender({ forwardId: "forward-B" });
    expect(notices()).toEqual(["DealDialogTargetChangedOutcomeUnknown"]);
  });

  test("a late answer from a dismissed dialog leaves the reopened one open", async () => {
    const d = mount();
    d.open();
    const old = pending();
    await d.submit();
    act(() => d.result.current.correction!.onClose());
    d.open();
    await act(async () => old().resolve());
    expect(d.shown()).toBe("VOID");
  });
});
