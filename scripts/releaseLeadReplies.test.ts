import { expect, test, vi } from "vitest";
import { runLeadReplyBackfill } from "./releaseLeadReplies";

const limits = {
  now: () => 0, startedAt: 0, timeoutMs: 1000,
  fail: (reason: string): never => { throw new Error(reason); },
};
const done = { isDone: true, continueCursor: null, checked: 1, changed: 1 };
const next = { isDone: false, continueCursor: "more", checked: 12, changed: 1 };

test("walks both platforms independently through short pages and reports only measured counts", () => {
  const convex = vi.fn()
    .mockReturnValueOnce({ ok: true, value: next })
    .mockReturnValueOnce({ ok: true, value: done })
    .mockReturnValueOnce({ ok: true, value: { ...done, checked: 0, changed: 0 } });
  expect(runLeadReplyBackfill({ ...limits, convex })).toEqual("13 historical DM replies checked. 2 lead updates.");
  expect(convex.mock.calls).toEqual([
    [["run", "leadReplies:backfillContactPage", '{"platform":"facebook","cursor":null}']],
    [["run", "leadReplies:backfillContactPage", '{"platform":"facebook","cursor":"more"}']],
    [["run", "leadReplies:backfillContactPage", '{"platform":"instagram","cursor":null}']],
  ]);
});

test.each([null, {}, { ...done, changed: 2 }, { ...done, changed: -1 }, { ...done, checked: 21 },
  { ...done, continueCursor: "more" }, { ...next, checked: 0, changed: 0 },
])("a malformed or incomplete legacy DM report stops the rollout %#", value => {
  expect(() => runLeadReplyBackfill({ ...limits, convex: () => ({ ok: true, value }) })).toThrow(/unrecognised/);
});

test("the second platform can refuse the entire pass, including at the deadline or on a repeated cursor", () => {
  const convex = vi.fn()
    .mockReturnValueOnce({ ok: true, value: done })
    .mockReturnValueOnce({ ok: false, reason: "private" })
    .mockReturnValue({ ok: true, value: next });
  expect(() => runLeadReplyBackfill({ ...limits, convex })).toThrow(/instagram.*call failed/);
  expect(() => runLeadReplyBackfill({ ...limits, convex, now: () => 1000 })).toThrow(/deadline/);
  expect(() => runLeadReplyBackfill({ ...limits, convex })).toThrow(/stopped advancing/);
  expect(convex).toHaveBeenCalledTimes(4);
});
