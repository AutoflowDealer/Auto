// SCRUM-1177: the parsing, refusal and redaction rules of the signed-in runner
// (signedInVerdict.mjs), without any process, browser or file.
import { describe, expect, it } from "vitest";
import { approverSeatClerkIdJson } from "./resolveSeatClerkId.mjs";
import {
  debuggerRefusal,
  parseAttestation,
  parseDeals,
  parseSeatClerkId,
  redactSensitive,
} from "./signedInVerdict.mjs";

const ORG = "k17abc";
const DEAL_PAGES = {
  cash: `/${ORG}/sales/cash1/deal`,
  financed: `/${ORG}/sales/s2/deal`,
};

describe("debuggerRefusal", () => {
  it("accepts only a plain loopback http address with a port", () => {
    expect(debuggerRefusal("http://127.0.0.1:9222")).toBeNull();
    expect(debuggerRefusal("http://localhost:9222")).toBeNull();
    for (const bad of [
      "http://0.0.0.0:9222",
      "http://10.0.0.5:9222",
      "https://127.0.0.1:9222",
      "http://127.0.0.1",
      "http://127.0.0.1:9222/json",
      "http://u:p@127.0.0.1:9222",
      "nonsense",
    ]) {
      expect(debuggerRefusal(bad), bad).not.toBeNull();
    }
  });
});

describe("parseAttestation", () => {
  const body = (role: string) =>
    JSON.stringify({ orgId: ORG, approver: { roleName: role } }, null, 2);
  it("returns the organisation of a seat that holds the role, ignoring CLI noise", () => {
    expect(parseAttestation(`noise\n${body("SALES")}\nmore`, "SALES")).toEqual({
      orgId: ORG,
    });
  });
  it("refuses a seat in another role, no JSON, bad JSON and a missing org", () => {
    expect(parseAttestation(body("OWNER"), "SALES").error).toContain("not SALES");
    expect(parseAttestation("nothing", "SALES").error).toContain("no JSON");
    expect(parseAttestation("{ nope }", "SALES").error).toContain("not valid");
    expect(
      parseAttestation(JSON.stringify({ approver: { roleName: "SALES" } }), "SALES")
        .error,
    ).toContain("no orgId");
  });
});

describe("redactSensitive", () => {
  it("removes session parameters, bearer tokens and JWTs", () => {
    const text =
      "GET /x?__clerk_db_jwt=abc123&a=1 __session=eyJhbGciOi.payload.sig Bearer abc.def-ghi token=zzz";
    const out = redactSensitive(text);
    expect(out).not.toMatch(/abc123|payload|abc\.def|zzz/);
    expect(out).toContain("__clerk_db_jwt=REDACTED");
    expect(out).toContain("a=1");
    expect(out).toContain("Bearer REDACTED");
  });
  it("leaves ordinary text alone", () => {
    expect(redactSensitive("Clicking <a> Reports")).toBe("Clicking <a> Reports");
  });
});

// SCRUM-1177: the repository is public, so nothing a signed-in run publishes may
// carry a session credential or a seat identity. All values here are fake.
describe("redactSensitive on published text", () => {
  it.each([
    ["a suffixed dev browser cookie", "__clerk_db_jwt_AbC=dvb_123456789abcdef", "123456789abcdef"],
    ["a suffixed session cookie", "__session_AbC=opaque12345", "opaque12345"],
    ["a bare dev browser value in JSON", '"value":"dvb_123456789abcdef"', "123456789abcdef"],
    ["a URL-encoded equals sign", "next=%2Fx%3F__session%3Dabcdef", "abcdef"],
    ["an email address", "signed in as person@example.com today", "person@"],
    ["a URL-encoded email address", "?email_address=person%40example.com", "person%40"],
    ["a masked email address", "lookup for pe****@example.com failed", "@example.com"],
  ])("removes %s", (_name, text, secret) => {
    const out = redactSensitive(text);
    expect(out).not.toContain(secret);
    expect(out).toContain("REDACTED");
  });

  it.each([
    "session_count=3 and __sessionStorage is empty",
    "the dvb_ prefix marks a dev browser value",
    "pnpm@11.13.0 and @antithesishq/bombadil",
  ])("keeps %s readable", (text) => {
    expect(redactSensitive(text)).toBe(text);
  });
});

describe("resolveSeatClerkId", () => {
  it("prints the approver id and the Clerk frontend origin, and never the secret key or the email", async () => {
    const key = `pk_test_${Buffer.from("good-cat-12.clerk.accounts.dev$").toString("base64")}`;
    const text = await approverSeatClerkIdJson(
      {
        E2E_APPROVER_USER: "approver@example.test",
        CLERK_SECRET_KEY: "sk_test_SECRET",
        NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: key,
      },
      async ({ email, secretKey }: { email: string; secretKey?: string }) => {
        expect(email).toBe("approver@example.test");
        expect(secretKey).toBe("sk_test_SECRET");
        return "user_2abC";
      },
    );
    expect(JSON.parse(text)).toEqual({
      approverClerkUserId: "user_2abC",
      clerkOrigin: "https://good-cat-12.clerk.accounts.dev",
    });
    expect(text).not.toContain("SECRET");
    expect(text).not.toContain("example.test");
    await expect(approverSeatClerkIdJson({}, async () => "x")).rejects.toThrow(/E2E_APPROVER_USER/);
  });
});

describe("parseSeatClerkId", () => {
  it("returns the approver Clerk id and the Clerk origin, and refuses anything else", () => {
    expect(
      parseSeatClerkId(JSON.stringify({ approverClerkUserId: "user_2abC", clerkOrigin: "https://a.b.dev" })),
    ).toEqual({ approverClerkUserId: "user_2abC", clerkOrigin: "https://a.b.dev" });
    expect(parseSeatClerkId('{"approverClerkUserId":"user_1"}')).toEqual({
      approverClerkUserId: "user_1",
      clerkOrigin: null,
    });
    for (const bad of ["", "{", "{}", '{"approverClerkUserId":"x y"}', '{"approverClerkUserId":5}']) {
      expect(parseSeatClerkId(bad), bad).toHaveProperty("error");
    }
  });
});

describe("parseDeals", () => {
  const cash = { saleId: "cash1", path: DEAL_PAGES.cash };
  const file = (over: Record<string, unknown> = {}) =>
    JSON.stringify({ orgId: ORG, cash, financed: { saleId: "s2", path: DEAL_PAGES.financed }, ...over });
  const cashAt = (saleId: unknown, path: unknown) => file({ cash: { saleId, path } });

  it("returns the two deal pages of the attested organisation", () => {
    expect(parseDeals(file(), ORG)).toEqual(DEAL_PAGES);
  });

  it.each([
    ["no JSON", "nope"],
    ["null", "null"],
    ["another organisation", file({ orgId: "other" })],
    ["no financed deal", file({ financed: undefined })],
    ["a non-string path", cashAt("cash1", 5)],
    ["a full address", cashAt("a", `http://evil.test/${ORG}/sales/a/deal`)],
    ["a protocol-relative address", cashAt("a", `//${ORG}/sales/a/deal`)],
    ["a trailing slash", cashAt("cash1", `${DEAL_PAGES.cash}/`)],
    ["a query", cashAt("cash1", `${DEAL_PAGES.cash}?__session=x`)],
    ["a dot segment", cashAt("..", `/${ORG}/sales/../deal`)],
    ["a list page", cashAt("cash1", `/${ORG}/sales`)],
    ["another organisation's page", cashAt("a", "/other/sales/a/deal")],
    ["an application page", cashAt("a", `/${ORG}/applications/a/deal`)],
    ["a page of another sale than its own", cashAt("cash1", `/${ORG}/sales/other/deal`)],
    ["no sale id", file({ cash: { path: DEAL_PAGES.cash } })],
    ["a sale id that is not a string", cashAt(["cash1"], DEAL_PAGES.cash)],
    ["a sale id with a slash", cashAt("a/b", `/${ORG}/sales/a/b/deal`)],
    ["one sale for both deals", file({ financed: cash })],
  ])("refuses %s, without repeating the file", (_name, text) => {
    const parsed = parseDeals(text, ORG);
    expect(parsed).toHaveProperty("error");
    expect(JSON.stringify(parsed)).not.toMatch(/evil|__session|other\//);
  });
});
