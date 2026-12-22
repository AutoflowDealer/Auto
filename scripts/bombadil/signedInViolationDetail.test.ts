// SCRUM-1178: what a violation publishes about itself. Every input shape below was
// read off a real `bombadil trace --json` dump (Bombadil 0.8.0); all values are
// invented.
import { describe, expect, it } from "vitest";
import { publishableVerdict } from "./signedInVerdict.mjs";
import {
  classifyConsoleMessage,
  describeViolations,
  routeTemplate,
} from "./violationDetail.mjs";

const ORG = "k17abc";
const BASE = "http://localhost:3000";
// No labels: the real-tree scan for them is signedInConsoleLabels.test.ts's to prove.
const WHERE = { origin: BASE, orgId: ORG, labels: [] };
const START = 1_797_938_000_000_000;

interface StateInput {
  path?: string;
  ms?: number;
  action?: unknown;
  settled?: boolean;
  denied?: Record<string, unknown>;
  console?: string[];
  violations?: unknown[];
}

const line = (index: number, s: StateInput) =>
  JSON.stringify({
    index,
    metadata: {
      timestamp: START + (s.ms ?? index * 100) * 1000,
      action: s.action ?? null,
      state: { url: `${BASE}${s.path ?? `/${ORG}/dashboard`}` },
      snapshots: [
        { name: "pageSettled", value: s.settled ?? false },
        { name: "deniedFacts", value: s.denied ?? { denied: false, strayContent: 0 } },
        {
          name: "consoleErrors",
          value: (s.console ?? []).map((message) => ({ level: "error", message })),
        },
      ],
      violations: s.violations ?? [],
    },
  });
const trace = (...states: StateInput[]) => states.map((s, i) => line(i, s)).join("\n");

const violation = (name: string, failed: "False" | "Eventually") => ({
  name,
  violation: {
    Always: {
      violation:
        failed === "False"
          ? { False: { time: START, condition: "() => secret", snapshots: [] } }
          : { Eventually: { reason: { TimedOut: START } } },
    },
  },
});
const guard = (failed: "False" | "Eventually") => violation("roleRespectsRouteGuards", failed);

describe("routeTemplate", () => {
  it("replaces the organisation and record ids and keeps the known route words", () => {
    expect(routeTemplate(`${BASE}/${ORG}/sales/p57x37/deal?name=a#b`, WHERE)).toBe("/:org/sales/:id/deal");
    expect(routeTemplate(`${BASE}/${ORG}/leads/ahmad`, WHERE)).toBe("/:org/leads/:id");
    expect(routeTemplate(`${BASE}/otherorg1/payroll`, WHERE)).toBe("/:id/payroll");
    expect(routeTemplate("https://x.clerk.accounts.dev/v1/handshake", WHERE)).toBe("off-origin");
    expect(routeTemplate(undefined, WHERE)).toBe("unknown");
  });
});

describe("describeViolations for a route guard", () => {
  const dirty = {
    denied: false,
    strayContent: 4,
    strayBySelector: { "main table": 1, "main [data-testid]": 3 },
    strayTestIds: ["payroll-table", "row-k57abc123", "Ahmad", "lead-card"],
  };

  it("says where, after what, and what was on screen", () => {
    const [first] = describeViolations(
      trace(
        { path: `/${ORG}/dashboard`, ms: 0, denied: { denied: false, strayContent: 7 }, settled: true },
        { path: `/${ORG}/payroll`, ms: 450, action: "Back", denied: dirty, violations: [guard("False")] },
      ),
      WHERE,
    ).details;
    expect(first).toEqual({
      property: "roleRespectsRouteGuards",
      state: 1,
      msSinceEntryStart: 450,
      route: "/:org/payroll",
      previousRoute: "/:org/dashboard",
      lastAction: "Back",
      settled: false,
      occurrences: 1,
      guard: {
        part: "content-on-screen",
        denied: false,
        carriedContent: "unknown",
        strayContent: 4,
        strayBySelector: { "main table": 1, "main [data-testid]": 3 },
        strayTestIds: ["lead-card", "payroll-table"],
        previous: { denied: false, strayContent: 7 },
      },
    });
  });

  it("says how many of the elements were leftovers, as a number only", () => {
    const [first, second] = describeViolations(
      trace(
        { path: `/${ORG}/payroll`, denied: { ...dirty, carriedContent: 3 }, violations: [guard("False")] },
        { path: `/${ORG}/payroll`, denied: { ...dirty, carriedContent: "<b>secret</b>" }, violations: [guard("False")] },
      ),
      WHERE,
    ).details;
    expect(first?.guard?.carriedContent).toBe(3);
    expect(second?.guard?.carriedContent).toBe("unknown");
  });

  it("tells a denial that never came from content on screen", () => {
    const [first] = describeViolations(
      trace({ path: `/${ORG}/accounting`, violations: [guard("Eventually")] }),
      WHERE,
    ).details;
    expect(first?.guard).toMatchObject({ part: "no-denial-within-10s" });
  });

  it("counts repeats once and caps the distinct details of each property", () => {
    const repeated = Array.from({ length: 40 }, () => ({
      path: `/${ORG}/payroll`,
      violations: [guard("False")],
    }));
    const same = describeViolations(trace(...repeated), WHERE);
    expect(same.details.map((d) => d.occurrences)).toEqual([1, 39]);
    expect(same.omitted).toBe(0);

    const distinct = Array.from({ length: 9 }, (_, i) => ({
      path: `/${ORG}/payroll`,
      denied: { denied: false, strayContent: i + 1 },
      violations: [guard("False")],
    }));
    const capped = describeViolations(
      trace(...distinct, { violations: [violation("noConsoleErrors", "False")] }),
      WHERE,
    );
    expect(capped.details.filter((d) => d.property === "roleRespectsRouteGuards")).toHaveLength(5);
    expect(capped.details.filter((d) => d.property === "noConsoleErrors")).toHaveLength(1);
    expect(capped.omitted).toBe(4);
  });

  it("answers unknown for missing fields instead of failing", () => {
    const bare = JSON.stringify({ metadata: { violations: [{ name: "roleRespectsRouteGuards" }] } });
    expect(describeViolations(bare, WHERE).details).toEqual([
      {
        property: "roleRespectsRouteGuards",
        state: "unknown",
        msSinceEntryStart: "unknown",
        route: "unknown",
        previousRoute: "none",
        lastAction: "unknown",
        settled: "unknown",
        occurrences: 1,
        guard: {
          part: "unknown",
          denied: "unknown",
          strayContent: "unknown",
          carriedContent: "unknown",
          strayBySelector: "unknown",
          strayTestIds: "unknown",
          previous: { denied: "unknown", strayContent: "unknown" },
        },
      },
    ]);
    const odd = JSON.stringify({ metadata: { snapshots: [null], violations: [null] } });
    expect(describeViolations(odd, WHERE).details[0]?.property).toBe("unknown");
    expect(describeViolations("not json\n{}", WHERE)).toEqual({ details: [], omitted: 0 });
  });

  it("names only the kind of the last action", () => {
    const kind = (action: unknown) =>
      describeViolations(trace({ action, violations: [guard("False")] }), WHERE).details[0]?.lastAction;
    expect(kind(null)).toBe("none");
    expect(kind({ TypeText: { text: "0790000000" } })).toBe("TypeText");
    expect(kind({ Custom: { name: "settle", arguments: [250] } })).toBe("Custom:settle");
    expect(kind({ Custom: { name: "0790000000" } })).toBe("unknown");
    expect(kind("0790000000")).toBe("unknown");
  });
});

describe("console messages", () => {
  it.each([
    ["Minified React error #418; visit https://react.dev/errors/418?args[]=Ahmad", "react-error #418"],
    ["Hydration failed because the server rendered text didn't match Ahmad", "hydration"],
    ["Failed to load resource: the server responded with a status of 404 (Not Found)", "resource 404 unknown"],
    [
      `Failed to load resource: the server responded with a status of 500 () ${BASE}/${ORG}/leads/j57abc?q=Ahmad`,
      "resource 500 /:org/leads/:id",
    ],
    ["[CONVEX Q(vehicles:list)] [Request ID: 0a1b2c] Server Error", "convex Q vehicles:list Server Error"],
    [
      "[CONVEX M(accounting/accountSnapshots:add)] Uncaught ConvexError: Ahmad",
      "convex M accounting/accountSnapshots:add ConvexError",
    ],
    ["[CONVEX M(ahmad/haddad:add)] Uncaught ConvexError: x", "convex M unknown ConvexError"],
    // What Bombadil keeps of console.error(error), which is how Next prints a
    // caught render error: the first line, the error's name in front.
    ["Error: [CONVEX Q(vehicles:list)] [Request ID: 0a1b2c] Server Error", "convex Q vehicles:list Server Error"],
    ["ConvexError: [CONVEX Q(vehicles:list)] [Request ID: 0a1b2c] Server Error", "convex Q vehicles:list Server Error"],
    ["Error: [CONVEX Q(ahmad:list)] [Request ID: 0a1b2c] Server Error", "convex Q unknown Server Error"],
    ["Ahmad: [CONVEX Q(vehicles:list)] Server Error", "unclassified"],
    ["Uncaught (in promise) TypeError: Ahmad is not a function", "uncaught TypeError"],
    ["typed by Ahmad", "unclassified"],
  ])("classifies %s", (message, kind) => {
    expect(classifyConsoleMessage(message, WHERE).kind).toBe(kind);
  });

  // Ids of every shape the app or Convex prints, several of them holding listed words.
  const IDS = [
    "9a7f3c1e0be41d77",
    "0be41d77aa10ffee",
    "3f2a9c1e-0a7b-4be2-a1d4-9a7c2e5b1f00",
    "k57abc9be2on4of7to1at3x",
    "7.of.data.9",
    "load-on-read",
    "error.in.query",
    "QUERY_7_read",
    "0123456789",
  ];
  const request = (id: string) => `[CONVEX Q(vehicles:list)] [Request ID: ${id}] Server Error`;

  it.each([
    ["a Convex request id", request],
    ["a quoted id in JSON", (id: string) => `Request failed {"requestId":"${id}"}`],
    ["an id ending a sentence", (id: string) => `Cannot read document ${id}.`],
    ["an id in a URL", (id: string) => `Failed to fetch ${BASE}/api/x/${id}?q=${id}`],
  ])("gives one hash whatever %s is", (_, message) => {
    const hashes = new Set(IDS.map((id) => classifyConsoleMessage(message(id), WHERE).hash));

    expect([...hashes]).toHaveLength(1);
  });

  it("keeps a later, different error visible behind one that repeats with new ids", () => {
    const states = IDS.map((id) => ({ console: [request(id)], violations: [violation("noConsoleErrors", "False")] }));
    const found = describeViolations(
      trace(...states, {
        console: ["Uncaught TypeError: x"],
        violations: [violation("noConsoleErrors", "False")],
      }),
      WHERE,
    );

    // The first state of an entry has no previous route, so it is a detail of its own.
    expect(found.details.map((d) => [d.console?.messages[0]?.kind, d.occurrences])).toEqual([
      ["convex Q vehicles:list Server Error", 1],
      ["convex Q vehicles:list Server Error", IDS.length - 1],
      ["uncaught TypeError", 1],
    ]);
  });

  it("leaves words of one or two letters out of the hash", () => {
    const hash = (value: string) => classifyConsoleMessage(`Failed to load ${value}`, WHERE).hash;

    expect(hash("on")).toBe(hash("zz"));
    expect(hash("at")).toBe(hash("q"));
  });

  it("groups by a hash that no name, number or id can change", () => {
    const hash = (message: string) => classifyConsoleMessage(message, WHERE).hash;
    expect(hash("Cannot read lead Ahmad 0790000000")).toBe(hash("Cannot read lead Sara 0781111111"));
    expect(hash("Cannot read lead Ahmad")).not.toBe(hash("Failed to fetch lead Ahmad"));
    expect(hash("Cannot read lead Ahmad")).toMatch(/^[0-9a-f]{8}$/);
  });

  it("publishes a count and the kinds, and none of the text", () => {
    const secret = [
      "typed by Ahmad phone 0790000000 person@example.test",
      `GET ${BASE}/${ORG}/customers/j57abcdef?__session=eyJhbGciOi.payload.sig`,
      "[CONVEX Q(vehicles:list)] [Request ID: 0a1b2c] Server Error",
    ];
    const { details } = describeViolations(
      trace({ console: secret, violations: [violation("noConsoleErrors", "False")] }),
      WHERE,
    );
    expect(details[0]?.console).toMatchObject({ count: 3 });
    const published = JSON.stringify(publishableVerdict(details));
    expect(published).not.toMatch(/Ahmad|0790000000|example|j57abcdef|0a1b2c|payload|k17abc|secret/);
    expect(published).toContain("convex Q vehicles:list Server Error");
  });
});
