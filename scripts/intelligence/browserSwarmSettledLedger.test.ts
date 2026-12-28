import { getFunctionName, type FunctionReference } from "convex/server";
import { expect, it, vi } from "vitest";
import { readSettledLedger } from "./browserSwarmBoundaryAttacks";
import type { BoundaryMissionEnv } from "./browserSwarmBoundaryHarness";
import { BrowserSwarmOracleInconclusiveError } from "./browserSwarmEconomicOracle";

/** SCRUM-851: the wait for a posting that is queued in the outbox, without a mission around it. */
it("spends the extension once across the mission's ledger reads, and records no extension for a read after it is spent", async () => {
  let now = 1_000_000;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  try {
    const detail: Record<string, unknown> = {};
    const client = {
      query: async (ref: FunctionReference<"query">, args: unknown) => {
        const name = getFunctionName(ref);
        if (name === "accountingLedger:listAccountingEvents") return [];
        if (name === "accountingOutbox:listPending") {
          return (args as { status: string }).status !== "PENDING"
            ? []
            : [{ kind: "POST", sourceType: "expenses", sourceId: "exp-a", eventType: "EXPENSE_POSTED", attempts: 0 }];
        }
        throw new Error(`unscripted ${name}`);
      },
    };
    const env = { client, orgId: "org1", signal: new AbortController().signal, detail } as unknown as BoundaryMissionEnv;
    const options = {
      pollMs: 10,
      postingWaitMs: 100,
      sleep: async (ms: number) => {
        now += ms;
      },
    };
    const extraWait = { remainingMs: 300 };
    const started = now;
    await expect(readSettledLedger(env, options, "exp-a", { extraWait, until: () => false })).rejects.toBeInstanceOf(
      BrowserSwarmOracleInconclusiveError,
    );
    const first = now - started;
    expect(first).toBeGreaterThanOrEqual(100 + 300);
    expect(first).toBeLessThanOrEqual(100 + 300 + 3 * options.pollMs);
    expect(extraWait.remainingMs).toBe(0);

    const secondStarted = now;
    await expect(readSettledLedger(env, options, "exp-a", { extraWait, until: () => false })).rejects.toBeInstanceOf(
      BrowserSwarmOracleInconclusiveError,
    );
    expect(now - secondStarted).toBeLessThanOrEqual(100 + 2 * options.pollMs);
    const timeouts = detail.ledgerSettleTimeouts as { extendedForQueuedPost: boolean }[];
    expect(timeouts.map((timeout) => timeout.extendedForQueuedPost)).toEqual([true, false]);
  } finally {
    clock.mockRestore();
  }
});
