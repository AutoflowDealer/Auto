/** SCRUM-1206: which sections are open, where focus goes after a document, and the page's clock. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render, renderHook, screen } from "@testing-library/react";
import type { RecordedFeedback } from "../recordedFeedback";
import { financedDeal, NOW, paper, stagesAt, type FinancedDeal } from "./__fixtures__/testDeals";
import { useDealPageClock } from "./useDealPageClock";
import { sectionButtonId, useDealSections, type DealSectionKey } from "./useDealSections";
import { useNextDocumentFocus } from "./useNextDocumentFocus";

const SECTIONS: readonly DealSectionKey[] = ["money", "costs", "finance", "car", "papers", "log"];

beforeEach(() => {
  // Focus moves on the next frame, once what was opened is on screen.
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((run) => {
    run(0);
    return 0;
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the closed sections", () => {
  const renderSections = (deal: FinancedDeal, value: string | null = null) => {
    render(<>{SECTIONS.map((key) => <button key={key} type="button" id={sectionButtonId(key)}>{key}</button>)}</>);
    const onChange = vi.fn();
    const hook = renderHook(({ link }) => useDealSections(deal, { value: link, onChange }), { initialProps: { link: value } });
    const open = () => SECTIONS.filter((key) => hook.result.current.isOpen(key));
    return { ...hook, onChange, open };
  };

  test("all start closed, and a second press closes only that one", () => {
    const { result, open } = renderSections(financedDeal());
    expect(open()).toEqual([]);
    act(() => result.current.toggle("costs"));
    act(() => result.current.toggle("car"));
    expect(open()).toEqual(["costs", "car"]);
    act(() => result.current.toggle("costs"));
    expect(open()).toEqual(["car"]);
  });

  test.each([
    ["APPLICATION", "papers"],
    ["DELIVERY_ACTIONS", "papers"],
    ["APPRAISAL", "finance"],
    ["HANDOVER", "costs"],
    ["SETTLEMENT", "finance"],
  ] as const)("a link to the passed step %s opens %s and goes to it", (stage, section) => {
    const { open, onChange } = renderSections(financedDeal({ stages: stagesAt("DISBURSEMENT") }), stage);
    expect(open()).toEqual([section]);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: section }));
    expect(onChange).not.toHaveBeenCalled();
  });

  test("a section opened by a link can be closed, and the next link opens its own", () => {
    const { result, rerender, open } = renderSections(financedDeal({ stages: stagesAt("DISBURSEMENT") }), "HANDOVER");
    act(() => result.current.toggle("costs"));
    expect(open()).toEqual([]);
    rerender({ link: "APPRAISAL" });
    expect(open()).toEqual(["finance"]);
  });

  test("a link to the step the deal is on is dropped, and opens nothing", () => {
    const { open, onChange } = renderSections(financedDeal(), "HANDOVER");
    expect(open()).toEqual([]);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(null);
  });

  test("a link to a step that does not exist does nothing", () => {
    const { open, onChange } = renderSections(financedDeal(), "NOT_A_STAGE");
    expect(open()).toEqual([]);
    expect(onChange).not.toHaveBeenCalled();
  });

  test("going to an element opens its section and focuses it, or the section when it is not there", () => {
    const { result, open } = renderSections(financedDeal());
    render(<div id="inside">The invoice</div>);
    act(() => result.current.goTo("finance", "inside"));
    expect(open()).toEqual(["finance"]);
    expect(document.activeElement).toBe(screen.getByText("The invoice"));
    act(() => result.current.goTo("finance", "gone"));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "finance" }));
  });
});

describe("after a document", () => {
  const deal = financedDeal({ documents: [paper("id", "ID", "UPLOADED"), paper("salary", "Salary", "VERIFIED"), paper("bank", "Bank", "MISSING")] });
  const uploaded = (documentRuleId: string): RecordedFeedback => ({ documentRuleId, isDocumentAction: true });
  const renderFocus = (recorded: RecordedFeedback | null) => {
    render(<>{["id", "salary", "bank"].map((id) => <button key={id} type="button" data-rule-id={id}>{id}</button>)}</>);
    return renderHook((props: { recorded: RecordedFeedback | null }) => useNextDocumentFocus(props.recorded, deal), {
      initialProps: { recorded },
    });
  };

  test("focus goes to the next one still outstanding, once", () => {
    const recorded = uploaded("id");
    const { rerender } = renderFocus(recorded);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "bank" }));
    screen.getByRole("button", { name: "id" }).focus();
    rerender({ recorded });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "id" }));
    rerender({ recorded: uploaded("id") });
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "bank" }));
  });

  test.each([
    ["nothing was recorded", null],
    ["another kind of step was recorded", { isDocumentAction: false }],
  ])("focus stays where it is when %s", (_name, recorded) => {
    renderFocus(recorded);
    expect(document.activeElement).toBe(document.body);
  });
});

test("the clock moves every minute while the page is open, and stops with it", () => {
  vi.useFakeTimers({ now: NOW });
  const { result, unmount } = renderHook(() => useDealPageClock());
  expect(result.current).toEqual({ now: NOW, day: "2026-12-23" });
  act(() => vi.advanceTimersByTime(24 * 60 * 60_000));
  expect(result.current).toEqual({ now: NOW + 24 * 60 * 60_000, day: "2026-12-24" });
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
