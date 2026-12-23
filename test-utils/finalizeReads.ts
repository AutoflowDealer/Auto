import type { Id } from "../convex/_generated/dataModel";
import type { MutationCtx } from "../convex/_generated/server";
import { executeFinalizeDeal, type FinalizeDealInput } from "../convex/domains/deal/finalizeDeal";
import { requireTenantAuth } from "../convex/utils/tenancy";

type Runner = { run: <Result>(fn: (ctx: MutationCtx) => Promise<Result>) => Promise<Result> };

/** Runs the finalize command itself over a `db` that records what it reads, as `get <table>` / `query <table>`. */
export async function finalizeReads(
  as: unknown,
  ids: { orgId: Id<"organizations">; applicationId: Id<"financeApplications"> },
  depositResolution?: FinalizeDealInput["depositResolution"],
) {
  return await (as as Runner).run(async (ctx) => {
    const reads: string[] = [];
    const db = new Proxy(ctx.db, {
      get(target, property) {
        const member: unknown = Reflect.get(target, property);
        if (typeof member !== "function") return member;
        return (...args: unknown[]) => {
          if (property === "get") reads.push(`get ${String(args.at(-1)).replace(/^\d+/, "")}`);
          if (property === "query") reads.push(`query ${String(args[0])}`);
          return Reflect.apply(member, target, args);
        };
      },
    });
    const auth = await requireTenantAuth(ctx, ids.orgId);
    let refused = false;
    try {
      await executeFinalizeDeal(
        { ...ctx, db } as unknown as MutationCtx,
        { ...ids, depositResolution, idempotencyKey: "s1206-reads" },
        auth,
        true,
      );
    } catch {
      refused = true;
    }
    return { refused, reads };
  });
}

export const perTable = (reads: string[]) =>
  reads.reduce<Record<string, number>>((counts, read) => ({ ...counts, [read]: (counts[read] ?? 0) + 1 }), {});
