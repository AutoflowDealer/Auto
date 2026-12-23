/**
 * SCRUM-1206 delivery step 3.3: `dealPage.decision` offers the papers step if and only if at least one document command
 * would accept a call from the same person on a required paper still outstanding. ADR
 * `docs/adr/2026-12-22-scrum1206-server-decides-the-deal-step.md`.
 * Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { addActor, appOf, dealBuilders, decide, patch, type Actor, type Deal } from "../test-utils/dealPageDecisionFixture";
import { newApplication } from "../test-utils/financedDealFixture";
import {
  enterLetter, manualApplication, registerConvexModules, seedDealership, unapprovedManualApplication,
} from "../test-utils/manualFinanceHarness";
import { api } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import * as activeDocuments from "./utils/activeApplicationDocuments";
import { creditDecisionForStatus } from "./utils/financingEconomics";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");
registerConvexModules(MODULES);
const { seed, dealOf, approvedDeal, cashDeal, cashDealBeforeApproval, closedDeal } = dealBuilders(MODULES);

type Status = Doc<"financeApplications">["status"];
type Row = Doc<"applicationDocuments">["status"];
/** `NO_ROW`: the rule has no row yet. `SUPERSEDED`: its only row was replaced, so it has no live one. */
type Paper = Row | "NO_ROW" | "SUPERSEDED";

const STATES: Record<string, Paper[]> = {
  "none required": [],
  "no row": ["NO_ROW"],
  "a replaced row": ["SUPERSEDED"],
  missing: ["MISSING"],
  uploaded: ["UPLOADED"],
  rejected: ["REJECTED"],
  verified: ["VERIFIED"],
  waived: ["WAIVED"],
  "a mix": ["VERIFIED", "UPLOADED", "MISSING"],
  "all waiting for a verifier": ["UPLOADED", "UPLOADED", "WAIVED"],
};
const isOutstanding = (paper: Paper) => paper !== "VERIFIED" && paper !== "WAIVED";

const manualDeal = (s: Awaited<ReturnType<typeof seedDealership>>, applicationId: Id<"financeApplications">): Deal =>
  ({ t: s.t as unknown as Deal["t"], orgId: s.orgId, applicationId, owner: s.owner.as as unknown as Actor });

/** Each shape made by the real commands: stopped at PENDING_DOCS, and approved as far as the papers. */
const SHAPES = {
  cash: {
    before: async (tag: string) => (await cashDealBeforeApproval(tag, "PENDING_DOCS")).deal,
    approved: (tag: string) => cashDeal(tag, 20_000),
  },
  configured: {
    before: async (tag: string) => {
      const s = await seed(tag);
      return dealOf(s, (await newApplication(s)).applicationId);
    },
    approved: (tag: string) => approvedDeal(tag),
  },
  manual: {
    before: async (tag: string) => {
      const s = await seedDealership(tag);
      return manualDeal(s, await unapprovedManualApplication(s));
    },
    approved: async (tag: string) => {
      const s = await seedDealership(tag);
      const { applicationId } = await manualApplication(s);
      await enterLetter(s, applicationId);
      return manualDeal(s, applicationId);
    },
  },
};
type Shape = keyof typeof SHAPES;
const SHAPE_NAMES = Object.keys(SHAPES) as Shape[];

const storePdf = (d: Deal) =>
  d.t.run(async (ctx) => {
    const id = await ctx.storage.store(new Blob(["%PDF-1.4"], { type: "application/pdf" }));
    // convex-test records no content type, so it is patched on, as `documents.test.ts` does.
    await (ctx.db as unknown as { patch: (id: unknown, fields: unknown) => Promise<void> })
      .patch(id, { contentType: "application/pdf" });
    return id;
  });

/** Replaces the deal's rules and rows with exactly these papers, and one optional paper that must never count. */
async function lay(d: Deal, papers: Paper[], companyId?: Id<"financeCompanies">) {
  const fileId = await storePdf(d);
  return d.t.run(async (ctx) => {
    for (const row of await ctx.db.query("applicationDocuments").collect()) await ctx.db.delete(row._id);
    for (const rule of await ctx.db.query("companyDocumentRules").collect()) await ctx.db.delete(rule._id);
    const add = async (paper: Paper, isRequired: boolean, name: string) => {
      const ruleId = await ctx.db.insert("companyDocumentRules", { orgId: d.orgId, companyId, documentName: name, isRequired });
      if (paper === "NO_ROW") return { ruleId, documentId: undefined };
      const documentId = await ctx.db.insert("applicationDocuments", {
        orgId: d.orgId, applicationId: d.applicationId, ruleId,
        ...(paper === "SUPERSEDED" ? { status: "UPLOADED" as const, supersededAt: 1 } : { status: paper }),
        ...(paper === "MISSING" ? {} : { fileId }),
      });
      return { ruleId, documentId: paper === "SUPERSEDED" ? undefined : documentId };
    };
    await add("MISSING", false, "Optional");
    const laid = [];
    for (const [index, paper] of papers.entries()) laid.push(await add(paper, true, `Paper ${index}`));
    return laid;
  });
}

const accepted = (call: () => Promise<unknown>) => call().then(() => true, () => false);

/**
 * Whether any document command accepts this person on any outstanding paper, moving it forward: verify or waive its row,
 * or attach a file to a paper that waits for one (a second file on an uploaded paper moves nothing).
 */
async function commandsAccept(d: Deal, as: Actor, papers: Paper[], companyId?: Id<"financeCompanies">) {
  for (const [index, paper] of papers.entries()) {
    if (!isOutstanding(paper)) continue;
    const moves = (["VERIFIED", "WAIVED", "FILE"] as const).filter((move) => move !== "FILE" || paper !== "UPLOADED");
    for (const move of moves) {
      const { ruleId, documentId } = (await lay(d, papers, companyId))[index];
      const fileId = await storePdf(d);
      const ok = await accepted(async () => {
        if (move !== "FILE") {
          if (!documentId) throw new Error("No row to move.");
          return as.mutation(api.documents.updateDocumentStatus, {
            orgId: d.orgId, documentId, status: move, waiverReason: "Not needed.",
          });
        }
        // A row that exists takes a file directly; only a rule with none is started first.
        const row = documentId ?? await as.mutation(api.documents.ensureApplicationDocument, {
          orgId: d.orgId, applicationId: d.applicationId, ruleId,
        });
        return as.mutation(api.documents.saveDocumentFile, { orgId: d.orgId, documentId: row, fileId });
      });
      if (ok) return true;
    }
  }
  return false;
}

async function impersonatedOwner(d: Deal) {
  const owner = await d.t.run(async (ctx) =>
    (await ctx.db.query("roles").collect()).find((role) => role.orgId === d.orgId && role.isSystemOwnerRole)!);
  const actor = await addActor(d.t, d.orgId, []);
  await d.t.run(async (ctx) => {
    const membership = (await ctx.db.query("memberships").collect()).find((m) => m.userId === actor.userId)!;
    const grantId = await ctx.db.insert("impersonationGrants", {
      actorUserId: actor.userId, targetUserId: actor.userId, orgId: d.orgId, membershipId: membership._id,
      reason: "SCRUM-1206 regression", grantedAt: Date.now(), expiresAt: Date.now() + 600_000,
    });
    await ctx.db.patch(membership._id, { roleId: owner._id, impersonationGrantId: grantId });
  });
  return actor.as;
}

const UPLOAD = "create:finance_application";
const VERIFY = "verify:finance_documents";
const person = async (d: Deal, ...permissions: string[]) =>
  (await addActor(d.t, d.orgId, ["view:sales", ...permissions])).as;

async function peopleOf(d: Deal) {
  return [
    { name: "an uploader", as: await person(d, UPLOAD), holds: true },
    { name: "a verifier", as: await person(d, VERIFY), holds: true },
    { name: "both", as: await person(d, UPLOAD, VERIFY), holds: true },
    { name: "neither", as: await person(d, "view:finance_applications"), holds: false },
    { name: "the system owner", as: d.owner, holds: true },
    { name: "an impersonated owner", as: await impersonatedOwner(d), holds: true },
  ];
}

const offered = (answer: NonNullable<Awaited<ReturnType<typeof decide>>>) =>
  (answer.now.kind === "DO" && answer.now.action === "COMPLETE_PAPERS") || answer.also.some((action) => action === "COMPLETE_PAPERS");

/** `decide`, failing if anything was logged: an unexplained `UNKNOWN` must not pass. */
async function quietly(d: Deal, as: Actor) {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const answer = (await decide(d, as))!;
  expect(logged).not.toHaveBeenCalled();
  logged.mockRestore();
  return answer;
}

const moveTo = (d: Deal, status: Status) => patch(d, { status, creditDecision: creditDecisionForStatus(status) });
const tagOf = (text: string) => text.replace(/[^a-z]/gi, "");

describe.each(SHAPE_NAMES)("a %s deal before approval", (shape) => {
  test.each(["DRAFT", "PENDING_DOCS", "UNDER_REVIEW"] as const)("in %s offers the papers as the commands do", async (status) => {
    const d = await SHAPES[shape].before(tagOf(`pre${shape}${status}`));
    await moveTo(d, status);
    const people = await peopleOf(d);
    await lay(d, []);
    const unpapered = new Map<string, unknown>();
    for (const { name, as } of people) unpapered.set(name, (await quietly(d, as)).now);
    for (const [state, papers] of Object.entries(STATES)) {
      for (const { name, as } of people) {
        const expected = await commandsAccept(d, as, papers);
        await lay(d, papers);
        const answer = await quietly(d, as);
        expect({ state, name, offered: offered(answer) }).toEqual({ state, name, offered: expected });
        // The step itself does not move; approval alone already depends on the papers.
        if (status !== "UNDER_REVIEW") expect({ state, name, now: answer.now }).toEqual({ state, name, now: unpapered.get(name) });
      }
    }
  }, 120_000);
});

describe.each(SHAPE_NAMES)("a %s deal after approval", (shape) => {
  test("says who can move the papers, and whom the others wait on", async () => {
    const d = await SHAPES[shape].approved(tagOf(`post${shape}`));
    const people = await peopleOf(d);
    for (const [state, papers] of Object.entries(STATES)) {
      for (const { name, as, holds } of people) {
        const expected = await commandsAccept(d, as, papers);
        await lay(d, papers);
        const answer = await quietly(d, as);
        expect({ state, name, offered: offered(answer) }).toEqual({ state, name, offered: expected });
        if (shape === "cash" || !papers.some(isOutstanding)) {
          expect(answer.now).not.toMatchObject({ action: "COMPLETE_PAPERS" });
          continue;
        }
        const allUploaded = papers.filter(isOutstanding).every((paper) => paper === "UPLOADED");
        const waitingOn = holds && allUploaded ? "DOCUMENT_VERIFIER" : "CUSTOMER";
        const now = expected
          ? { kind: "DO", action: "COMPLETE_PAPERS" }
          : { kind: "WAIT", action: "COMPLETE_PAPERS", waitingOn, since: null };
        expect({ state, name, now: answer.now, blockers: answer.blockers, also: answer.also })
          .toEqual({ state, name, now, blockers: [], also: [] });
      }
    }
  }, 120_000);
});

describe("papers the commands refuse for another reason", () => {
  test("another organisation gets nothing and may do nothing", async () => {
    const d = await SHAPES.configured.approved("paperoutsider");
    const otherOrgId = await d.t.run((ctx) => ctx.db.insert("organizations", { name: "Other", createdAt: Date.now() }));
    const outsider = await addActor(d.t, otherOrgId, ["view:sales", UPLOAD, VERIFY]);
    expect(await commandsAccept(d, outsider.as, ["MISSING"])).toBe(false);
    await expect(decide(d, outsider.as)).rejects.toThrow(/not a member/);
    expect(await decide({ ...d, orgId: otherOrgId }, outsider.as)).toBeNull();
  });

  test("a closed deal still owed money accepts no document command and is offered none", async () => {
    const { deal } = await closedDeal("paperclosed");
    const people = await peopleOf(deal);
    for (const { name, as } of people) {
      expect(await commandsAccept(deal, as, ["MISSING", "NO_ROW"]), name).toBe(false);
      await lay(deal, ["MISSING", "NO_ROW"]);
      const answer = await quietly(deal, as);
      expect({ name, offered: offered(answer), now: answer.now }).toEqual({ name, offered: false, now: { kind: "NOT_COVERED" } });
    }
  });

  test.each(["REJECTED", "CANCELLED"] as const)("a %s deal is stopped and is offered none", async (status) => {
    const d = await SHAPES.configured.before(tagOf(`paper${status}`));
    await moveTo(d, status);
    await lay(d, ["MISSING"]);
    expect(offered(await quietly(d, d.owner))).toBe(false);
  });

  test.each(["before", "approved"] as const)("without its quote a rule with no row cannot be started (%s)", async (phase) => {
    const d = await SHAPES.configured[phase](`paperquote${phase}`);
    const { quoteId } = await appOf(d);
    await d.t.run((ctx) => ctx.db.delete(quoteId));
    const as = await person(d, UPLOAD);
    for (const papers of [["NO_ROW"], ["MISSING"]] as Paper[][]) {
      const expected = await commandsAccept(d, as, papers);
      expect(expected).toBe(papers[0] === "MISSING");
      await lay(d, papers);
      // Where the papers are the step, having nothing to move without the quote cannot say whom the deal waits on.
      if (phase === "approved" && !expected) {
        const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect((await decide(d, as))!.now).toEqual({ kind: "UNKNOWN", action: "COMPLETE_PAPERS" });
        expect(logged).toHaveBeenCalled();
        logged.mockRestore();
      } else {
        expect(offered(await quietly(d, as))).toBe(expected);
      }
    }
  });

  test("the rail showing a paper no command will take is UNKNOWN, never a wait for a verifier", async () => {
    const d = await SHAPES.configured.approved("paperforeign");
    const { quoteId } = await appOf(d);
    const companyId = await d.t.run(async (ctx) => {
      const quote = (await ctx.db.get(quoteId))!;
      const otherOrgId = await ctx.db.insert("organizations", { name: "Other", createdAt: Date.now() });
      await ctx.db.patch(quoteId, { orgId: otherOrgId });
      return quote.companyId!;
    });
    await lay(d, ["UPLOADED"], companyId);
    const as = await person(d, UPLOAD);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect((await decide(d, as))!.now).toEqual({ kind: "UNKNOWN", action: "COMPLETE_PAPERS" });
    expect(logged).toHaveBeenCalled();

    // A known paper for all lenders waits for a verifier, but the lender's own missing paper cannot be known.
    await lay(d, ["UPLOADED"]);
    await d.t.run(async (ctx) => {
      const ruleId = await ctx.db.insert("companyDocumentRules",
        { orgId: d.orgId, companyId, documentName: "Lender paper", isRequired: true });
      await ctx.db.insert("applicationDocuments",
        { orgId: d.orgId, applicationId: d.applicationId, ruleId, status: "MISSING" });
    });
    logged.mockClear();
    expect((await decide(d, as))!.now).toEqual({ kind: "UNKNOWN", action: "COMPLETE_PAPERS" });
    expect(logged).toHaveBeenCalled();
    // A known paper that this person can move is still theirs to do.
    expect((await decide(d, await person(d, VERIFY)))!.now).toEqual({ kind: "DO", action: "COMPLETE_PAPERS" });
    logged.mockRestore();
  });
});

/** The rail reads the rows once for every caller. Every later read, the papers' own, fails. */
function breakLaterReads() {
  const real = activeDocuments.readActiveApplicationDocuments;
  return vi.spyOn(activeDocuments, "readActiveApplicationDocuments")
    .mockImplementationOnce(real)
    .mockRejectedValue(new Error("index unavailable"));
}

describe("papers that cannot be read", () => {
  test.each(["before", "approved"] as const)("change no other answer (%s)", async (phase) => {
    const d = await SHAPES.configured[phase](`paperbroken${phase}`);
    await lay(d, ["MISSING"]);
    const as = await person(d, UPLOAD, "view:finance_applications", "review:finance_application");
    const clear = await quietly(d, as);
    expect(offered(clear)).toBe(true);
    const broken = breakLaterReads();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const answer = (await decide(d, as))!;
      const expected = phase === "before"
        ? { ...clear, also: clear.also.filter((action) => action !== "COMPLETE_PAPERS") }
        : { ...clear, now: { kind: "UNKNOWN", action: "COMPLETE_PAPERS" } };
      expect(answer).toEqual(expected);
      expect(logged).toHaveBeenCalled();
    } finally {
      broken.mockRestore();
      logged.mockRestore();
    }
  });
});

describe("a person with view:sales only", () => {
  test.each(["before", "approved"] as const)("is told the same whatever state the papers are in (%s)", async (phase) => {
    const d = await SHAPES.configured[phase](`paperhidden${phase}`);
    const as = await person(d);
    await lay(d, ["MISSING"]);
    const first = await quietly(d, as);
    expect(offered(first)).toBe(false);
    for (const [state, papers] of Object.entries(STATES).filter(([, papers]) => papers.some(isOutstanding))) {
      await lay(d, papers);
      const reads = vi.spyOn(activeDocuments, "readActiveApplicationDocuments");
      expect({ state, answer: await quietly(d, as) }).toEqual({ state, answer: first });
      // The rail's own read, and none for them.
      expect(reads).toHaveBeenCalledTimes(1);
      reads.mockRestore();
    }
  });
});
