/**
 * SCRUM-974 - a deal dialog acts on what the operator reviewed when it opened, never on what arrived since.
 * Cheque return, cheque face attestation, and taking back the payment to the finance company.
 */
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { ComponentProps } from "react";
import { buildDealDisbursementPresentation, useDealDisbursementActions } from "./useDealDisbursementActions";
import { useDealForwardActions } from "./useDealForwardActions";
import { useExpectedPaymentActions } from "./useExpectedPaymentActions";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import { useFinancedClosingReadiness } from "./useClosingReadiness";
import { FcChequePanel } from "./FcChequePanel";
import { DealPreRailNotices } from "./DealPreRailNotices";

type Args = Record<string, unknown>;
const mocks = vi.hoisted(() => ({
  send: vi.fn<(name: string, args: Record<string, unknown>) => Promise<void>>(async () => {}),
  toastError: vi.fn(),
  /** What the pre-finalize status query answers while it is asked; `undefined` is loading. */
  preFinalize: undefined as unknown,
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useMutation: (ref: Parameters<typeof getFunctionName>[0]) => (args: Args) => mocks.send(getFunctionName(ref), args),
    useQuery: () => undefined,
    useQueries: (queries: Record<string, unknown>) => ("status" in queries ? { status: mocks.preFinalize } : {}),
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
  type Live = { chequeId: string | null; version?: number; applicationId?: string; loading?: boolean; versionUnread?: boolean };
  const A: Live = { chequeId: "cheque-A" };
  function mount() {
    const view = renderHook(
      ({ chequeId, version = 1, applicationId = "app", loading, versionUnread }: Live) => {
        const deal = loading
          ? undefined
          : ({ disbursementReturn: { mayReturn: chequeId !== null, chequeId }, forward: { transferConfirmed: true } } as never);
        const actions = useDealDisbursementActions({
          orgId: "org" as never, applicationId: applicationId as never, deal, version: versionUnread ? undefined : version,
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

  test("return is not offered until the disbursement version is read", () => {
    const d = mount();
    d.rerender({ chequeId: "cheque-A", versionUnread: true });
    expect(d.result.current.shown).toBeUndefined();
    d.rerender(A);
    d.open();
    expect(d.result.current.state.open).toBe(true);
  });

  test.each([
    ["the deal", { chequeId: "cheque-A", loading: true }],
    ["the version", { chequeId: "cheque-A", versionUnread: true }],
  ])("while %s reloads the open dialog stays mounted and quiet", (_name, live) => {
    const d = mount();
    d.open();
    d.rerender(live);
    expect(d.result.current.shown?.open).toBe(true);
    expect(notices()).toEqual([]);
  });

  test("the dialog cannot be closed while its request is in flight, so its own success is never a change", async () => {
    const d = mount();
    d.open();
    const answer = pending();
    await d.submit();
    act(() => d.result.current.state.onClose());
    expect(d.result.current.state.open).toBe(true);
    d.rerender({ chequeId: null });
    await act(async () => answer().resolve());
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

  test("a lost response, a refused retry, then a change: the notice claims nothing about what was sent", async () => {
    const d = mount();
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    mocks.send.mockRejectedValueOnce(new ConvexError("refused"));
    await d.submit();
    mocks.toastError.mockReset();
    d.rerender({ chequeId: null });
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
  });
});

describe("attest the cheque face", () => {
  function mount() {
    function Harness({ chequeId, canManage = true }: Readonly<{ chequeId: string | null; canManage?: boolean }>) {
      const { cheque } = useExpectedPaymentActions({
        orgId: "org" as never, applicationId: "app" as never, chequeAllowed: true, trackRecorded: track, t,
      });
      return (
        <FcChequePanel
          canManage={canManage} canRegisterPayment={false} needsCorrection={false} chequeFaceAttested={false}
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
      revoke: () => view.rerender(<Harness chequeId="cheque-A" canManage={false} />),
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

  test("a lost response then a refusal: the operator still reads the refusal when the dialog closes", async () => {
    const d = mount();
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    const answer = pending();
    await d.submit();
    d.show(null);
    await act(async () => answer().reject(new ConvexError("already recorded")));
    expect(notices()).toEqual(["already recorded", "DealDialogTargetChanged"]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("Escape and Cancel do nothing while the request is in flight", async () => {
    const d = mount();
    d.open();
    const answer = pending();
    await d.submit();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeNull();
    await act(async () => answer().resolve());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notices()).toEqual([]);
  });

  test("losing the right to attest closes the dialog", () => {
    const d = mount();
    d.open();
    d.revoke();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
  });
});

test("another deal starts the cheque panel clean: an open attest dialog does not follow or come back", () => {
  const onAttest = async () => {};
  const notices_ = (applicationId: string) => (
    <DealPreRailNotices
      {...({} as ComponentProps<typeof DealPreRailNotices>)}
      fcCheque={{ onAttest, onCorrect: onAttest }}
      canCorrectAdvice
      t={t}
      onRegisterCheque={() => {}}
      deal={{ applicationId, chequePaymentRegistered: false, chequeFaceUnrecorded: true, unattestedChequeId: "cheque-A" } as never}
    />
  );
  const view = render(notices_("app-A"));
  fireEvent.click(screen.getByRole("button", { name: "FcAttestChequeFace" }));
  for (const applicationId of ["app-B", "app-A"]) {
    view.rerender(notices_(applicationId));
    expect(screen.queryByRole("dialog")).toBeNull();
  }
  expect(notices()).toEqual([]);
});

describe("take back the payment to the finance company", () => {
  type Live = {
    forwardId: string; transferConfirmed?: boolean; applicationId?: string; loading?: boolean;
    mayRecord?: boolean; setOff?: boolean; preFinalize?: "read" | "unread"; unwindUnread?: boolean;
  };
  const A: Live = { forwardId: "forward-A" };
  function mount() {
    const view = renderHook(
      ({ forwardId, transferConfirmed = false, applicationId = "app", loading, mayRecord = true, setOff, preFinalize, unwindUnread }: Live) => {
        const commandId = useCommandIdentity();
        const frozen = { planV2: true, mayRecord, applies: true, state: "SETTLED", onBooksForwardId: forwardId, transferConfirmed, onBooksMethod: setOff ? "SET_OFF" : "CASH" };
        return useDealForwardActions({
          orgId: "org" as never, applicationId: applicationId as never, commandId,
          deal: loading ? undefined : ({ forward: preFinalize ? { applies: false, onBooksForwardId: null } : frozen } as never),
          preFinalizeForward: preFinalize === "read" ? ({ state: "SETTLED", mayRecord, onBooksForwardId: forwardId } as never) : undefined,
          preFinalizeForwardSkipped: false,
          economicsCurrencyCode: "JOD", canConfirmFinanceDisbursement: true,
          canViewFinance: true, unwindBars: unwindUnread ? undefined : false, formatEconomics: String, t,
        });
      },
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

  test.each([
    ["the deal", { forwardId: "forward-A", loading: true }],
    ["the pre-finalize status", { forwardId: "forward-A", preFinalize: "unread" as const }],
    ["the unwind status", { forwardId: "forward-A", unwindUnread: true }],
  ])("while %s reloads the open dialog stays mounted and quiet", (_name, live) => {
    const d = mount();
    const base = "preFinalize" in live ? { forwardId: "forward-A", preFinalize: "read" as const } : A;
    d.rerender(base);
    d.open();
    d.rerender(live);
    expect(d.shown()).toBe("VOID");
    d.rerender(base);
    expect(d.shown()).toBe("VOID");
    expect(notices()).toEqual([]);
  });

  test("a pre-finalize read that shows another payment closes it", () => {
    const d = mount();
    d.rerender({ forwardId: "forward-A", preFinalize: "read" });
    d.open();
    d.rerender({ forwardId: "forward-B", preFinalize: "read" });
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
  });

  test("losing the right to correct closes it", () => {
    const d = mount();
    d.open();
    d.rerender({ forwardId: "forward-A", mayRecord: false });
    expect(d.shown()).toBeNull();
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
  });

  test("a set-off confirmed under an open void never says to report it returned", () => {
    const d = mount();
    d.rerender({ forwardId: "forward-A", setOff: true });
    d.open("VOID");
    d.rerender({ forwardId: "forward-A", setOff: true, transferConfirmed: true });
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
  });

  test("another deal drops the capture: coming back does not reopen it", () => {
    const d = mount();
    d.open();
    d.rerender({ forwardId: "forward-B", applicationId: "other" });
    expect(d.shown()).toBeNull();
    d.rerender(A);
    expect(d.shown()).toBeNull();
    expect(notices()).toEqual([]);
  });

  test("the dialog cannot be closed while its request is in flight, so its own success is never a change", async () => {
    const d = mount();
    d.open();
    const answer = pending();
    await d.submit();
    act(() => d.result.current.correction!.onClose());
    expect(d.shown()).toBe("VOID");
    d.rerender({ forwardId: "forward-B" });
    await act(async () => answer().resolve());
    expect(notices()).toEqual([]);
  });

  test("a late answer for one deal leaves another deal's dialog open", async () => {
    const d = mount();
    d.open();
    const old = pending();
    await d.submit();
    d.rerender({ forwardId: "forward-B", applicationId: "other" });
    d.open();
    await act(async () => old().resolve());
    expect(d.shown()).toBe("VOID");
  });

  test("a retry after a lost response is the same command, on the real command identity", async () => {
    const d = mount();
    d.open();
    mocks.send.mockRejectedValueOnce(lost);
    await d.submit();
    mocks.send.mockRejectedValueOnce(new ConvexError("refused"));
    await d.submit();
    await d.submit();
    const [first, second, third] = voided();
    expect(second).toEqual(first);
    expect(third.idempotencyKey).not.toBe(first.idempotencyKey);
    mocks.toastError.mockReset();
    d.open();
    d.rerender({ forwardId: "forward-B" });
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
  });
});

describe("the pre-finalize status: skipped is not loading (SCRUM-974)", () => {
  type Live = { status?: string; canView?: boolean; permissionsLoading?: boolean };
  function mount() {
    mocks.preFinalize = { state: "SETTLED", mayRecord: true, onBooksForwardId: "forward-A" };
    const view = renderHook(
      ({ status = "APPROVED", canView = true, permissionsLoading = false }: Live) => {
        const commandId = useCommandIdentity();
        const deal = { status, forward: { applies: false, onBooksForwardId: null } };
        const read = useFinancedClosingReadiness({
          orgId: "org" as never, applicationId: "app" as never, deal,
          canViewApplications: canView && !permissionsLoading, permissionsLoading,
        });
        return useDealForwardActions({
          orgId: "org" as never, applicationId: "app" as never, commandId, deal: deal as never,
          preFinalizeForward: read.preFinalizeForward, preFinalizeForwardSkipped: read.preFinalizeForwardSkipped,
          economicsCurrencyCode: "JOD", canConfirmFinanceDisbursement: true, canViewFinance: true,
          unwindBars: false, formatEconomics: String, t,
        });
      },
      { initialProps: {} as Live },
    );
    act(() => view.result.current.correction!.onOpen("VOID"));
    return view;
  }

  test.each([
    ["the right to view applications is revoked", { canView: false }],
    ["the deal is cancelled in the same update", { status: "CANCELLED" }],
  ])("%s: the open dialog closes with the notice and nothing can be sent", (_name, live) => {
    const d = mount();
    d.rerender(live);
    expect(d.result.current.correction).toBeUndefined();
    expect(notices()).toEqual(["DealDialogTargetChanged"]);
  });

  test.each([
    ["the status reloads", {}],
    ["the permissions reload", { permissionsLoading: true }],
  ])("while %s the dialog stays open and quiet", (_name, live: Live) => {
    const d = mount();
    mocks.preFinalize = undefined;
    d.rerender(live);
    expect(d.result.current.correction?.open).toBe("VOID");
    expect(notices()).toEqual([]);
  });
});

describe("a correction in flight belongs to its own deal (SCRUM-974)", () => {
  function mount() {
    const view = renderHook(
      ({ applicationId }: { applicationId: string }) => {
        const commandId = useCommandIdentity();
        return useDealForwardActions({
          orgId: "org" as never, applicationId: applicationId as never, commandId,
          deal: { forward: { planV2: true, mayRecord: true, applies: true, state: "SETTLED", onBooksForwardId: "forward-" + applicationId } } as never,
          preFinalizeForward: undefined, preFinalizeForwardSkipped: true, economicsCurrencyCode: "JOD",
          canConfirmFinanceDisbursement: true, canViewFinance: true, unwindBars: false, formatEconomics: String, t,
        });
      },
      { initialProps: { applicationId: "A" } },
    );
    const open = () => act(() => view.result.current.correction!.onOpen("VOID"));
    const submit = async () => {
      await act(async () => { void view.result.current.correction!.onConfirm("wrong payment"); });
    };
    return { ...view, open, submit, state: () => view.result.current.correction! };
  }

  test("deal A's pending request does not lock deal B's dialog", async () => {
    const d = mount();
    d.open();
    pending();
    await d.submit();
    d.rerender({ applicationId: "B" });
    d.open();
    expect(d.state().submitting).toBe(false);
    act(() => d.state().onClose());
    expect(d.state().open).toBeNull();
  });

  test("deal A's late answer clears neither deal B's in-flight state nor its dialog", async () => {
    const d = mount();
    d.open();
    const first = pending();
    await d.submit();
    d.rerender({ applicationId: "B" });
    d.open();
    pending();
    await d.submit();
    await act(async () => first().resolve());
    expect(d.state().submitting).toBe(true);
    expect(d.state().open).toBe("VOID");
  });
});
