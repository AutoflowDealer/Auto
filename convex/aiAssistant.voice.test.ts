// @vitest-environment node
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import { expectAppError } from "../test-utils/expectAppError";
import { MASTER_KEY, pauseScheduler, seedDealership, switchOnAi } from "../test-utils/aiDraftsFixture";
import type { AiTest, Dealership } from "../test-utils/aiDraftsFixture";
import schema from "./schema";
import { api } from "./_generated/api";
import { getValidatedEnv } from "./utils/env";

const NOT_ENABLED = "The assistant is not turned on for this dealership.";
const RATE_LIMITED = "Too many assistant requests. Please wait and try again.";
const NOT_MEMBER = "Unauthorized: You are not a member of this organization.";
const TRANSCRIBER_URL = "https://stt.internal.example/v1/transcribe";
const TOKEN = "SENTINEL_TOKEN_456";

const ORIGINAL_MASTER = process.env.AI_KEY_ENCRYPTION_KEY;
const NOW = new Date("2026-11-28T22:30:00Z");

interface TranscriberCall {
  url: string;
  authorization: string | null;
  contentType: string | null;
  bytes: number;
}

let calls: TranscriberCall[] = [];
let transcriberAnswer: () => Response | Promise<Response>;
let logged: string[] = [];

beforeEach(() => {
  process.env.AI_KEY_ENCRYPTION_KEY = MASTER_KEY;
  process.env.CLERK_JWT_ISSUER_DOMAIN ??= "https://test.clerk.accounts.dev";
  process.env.NEXT_PUBLIC_APP_URL ??= "https://test.example.com";
  vi.stubEnv("ASSISTANT_TRANSCRIBER_MODE","self_hosted");
  process.env.ASSISTANT_TRANSCRIBER_URL = TRANSCRIBER_URL;
  process.env.ASSISTANT_TRANSCRIBER_TOKEN = TOKEN;
  delete process.env.AUTOFLOW_DEPLOYMENT_CLASS;
  calls = [];
  logged = [];
  transcriberAnswer = () => new Response(JSON.stringify({ text: "  paid 35 for fuel  " }), { status: 200 });
  const capture = (...args: unknown[]) => {
    logged.push(args.map(String).join(" "));
  };
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "info").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
  vi.spyOn(console, "debug").mockImplementation(capture);
  pauseScheduler();
  vi.setSystemTime(NOW);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      const body = init?.body;
      calls.push({
        url: String(input),
        authorization: headers.get("authorization"),
        contentType: headers.get("content-type"),
        bytes: body instanceof ArrayBuffer ? body.byteLength : -1,
      });
      return await transcriberAnswer();
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.ASSISTANT_TRANSCRIBER_URL;
  delete process.env.ASSISTANT_TRANSCRIBER_TOKEN;
  delete process.env.AUTOFLOW_DEPLOYMENT_CLASS;
  if (ORIGINAL_MASTER === undefined) delete process.env.AI_KEY_ENCRYPTION_KEY;
  else process.env.AI_KEY_ENCRYPTION_KEY = ORIGINAL_MASTER;
});

function newT(): AiTest {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  registerRateLimiter(t);
  return t;
}

async function grantCreateExpenses(t: AiTest, d: Dealership): Promise<void> {
  await t.run(async (ctx) => {
    const role = (await ctx.db.query("roles").take(50)).find((row) => row.orgId === d.orgId);
    if (role) await ctx.db.patch(role._id, { permissions: [...role.permissions, "create:expenses"] });
  });
}

/** Another member of the same dealership, same role. */
async function addMember(t: AiTest, d: Dealership, subject: string): Promise<void> {
  await t.run(async (ctx) => {
    const role = (await ctx.db.query("roles").take(50)).find((row) => row.orgId === d.orgId);
    if (!role) throw new Error("no role");
    const userId = await ctx.db.insert("users", { clerkId: subject, email: `${subject}@example.com`, name: subject });
    await ctx.db.insert("memberships", { orgId: d.orgId, userId, roleId: role._id });
  });
}

async function ready(parts: { master?: boolean; org?: boolean; key?: boolean } = {}): Promise<{ t: AiTest; d: Dealership }> {
  const t = newT();
  const d = await seedDealership(t);
  await grantCreateExpenses(t, d);
  await switchOnAi(t, d, parts);
  return { t, d };
}

const audio = (bytes: number): ArrayBuffer => new Uint8Array(bytes).fill(5).buffer;
const transcribe = (t: AiTest, d: Dealership, args: { bytes?: number; mimeType?: string; subject?: string } = {}) =>
  t.withIdentity({ subject: args.subject ?? d.subject }).action(api.aiAssistant.transcribeVoiceNote, {
    orgId: d.orgId,
    audio: audio(args.bytes ?? 2000),
    mimeType: args.mimeType ?? "audio/webm;codecs=opus",
  });
const availability = (t: AiTest, d: Dealership) =>
  t.withIdentity({ subject: d.subject }).query(api.aiAssistant.getAvailability, { orgId: d.orgId });

async function tableCounts(t: AiTest): Promise<Record<string, number>> {
  return await t.run(async (ctx) => ({
    proposals: (await ctx.db.query("aiAssistantProposals").take(50)).length,
    drafts: (await ctx.db.query("aiDrafts").take(50)).length,
    expenses: (await ctx.db.query("expenses").take(50)).length,
    storage: (await ctx.db.system.query("_storage").take(50)).length,
    scheduled: (await ctx.db.system.query("_scheduled_functions").take(50)).length,
  }));
}

describe("the happy path", () => {
  test("returns the trimmed text, sends the bytes once, and writes nothing anywhere", async () => {
    const { t, d } = await ready();
    const before = await tableCounts(t);
    expect(await transcribe(t, d, { bytes: 2000 })).toEqual({ status: "ready", text: "paid 35 for fuel" });
    expect(calls).toEqual([{ url: TRANSCRIBER_URL, authorization: `Bearer ${TOKEN}`, contentType: "audio/webm;codecs=opus", bytes: 2000 }]);
    expect(await tableCounts(t)).toEqual(before);
  });

  test("a transcriber that hears nothing is a failed no_speech result, not a refusal", async () => {
    const { t, d } = await ready();
    transcriberAnswer = () => new Response(JSON.stringify({ text: "   " }), { status: 200 });
    expect(await transcribe(t, d)).toEqual({ status: "failed", reason: "no_speech" });
  });

  test("a transcriber error is a failed transcriber_error result and logs no secret", async () => {
    const { t, d } = await ready();
    transcriberAnswer = () => new Response("SENTINEL_BODY", { status: 503 });
    expect(await transcribe(t, d)).toEqual({ status: "failed", reason: "transcriber_error" });
    const everything = logged.join("\n");
    for (const secret of [TOKEN, "stt.internal.example", "SENTINEL_BODY"]) expect(everything).not.toContain(secret);
  });

  test("a sunk preview deployment makes no call and reports transcriber_error", async () => {
    const { t, d } = await ready();
    const originalCloudUrl = process.env.CONVEX_CLOUD_URL;
    process.env.AUTOFLOW_DEPLOYMENT_CLASS = "preview";
    process.env.CONVEX_CLOUD_URL = "https://preview-xyz-123.convex.cloud";
    try {
      expect(await transcribe(t, d)).toEqual({ status: "failed", reason: "transcriber_error" });
      expect(calls).toHaveLength(0);
    } finally {
      if (originalCloudUrl === undefined) delete process.env.CONVEX_CLOUD_URL;
      else process.env.CONVEX_CLOUD_URL = originalCloudUrl;
    }
  });
});

describe("refusals never reach the transcriber", () => {
  test("an employee can dictate without permission to record an expense", async () => {
    const t = newT();
    const d = await seedDealership(t);
    await switchOnAi(t, d);
    await transcribe(t, d);
    expect(calls).toHaveLength(1);
  });

  test("a signed-in user who is not a member", async () => {
    const { t, d } = await ready();
    await t.run(async (ctx) => {
      await ctx.db.insert("users", { clerkId: "stranger", email: "s@example.com", name: "S" });
    });
    await expectAppError(transcribe(t, d, { subject: "stranger" }), "UNAUTHORIZED", NOT_MEMBER);
    expect(calls).toHaveLength(0);
  });

  test.each([
    ["the platform switch is off", { master: false }],
    ["the dealership switch is off", { org: false }],
    ["no key is stored", { key: false }],
  ])("%s", async (_label, parts) => {
    const { t, d } = await ready(parts);
    await expectAppError(transcribe(t, d), "AI_ASSISTANT_NOT_ENABLED", NOT_ENABLED);
    expect(calls).toHaveLength(0);
  });

  test("the transcriber URL is not configured", async () => {
    const { t, d } = await ready();
    delete process.env.ASSISTANT_TRANSCRIBER_URL;
    await expectAppError(transcribe(t, d), "AI_ASSISTANT_NOT_ENABLED", NOT_ENABLED);
    expect(calls).toHaveLength(0);
  });

  test("the sixth call by one member in a minute", async () => {
    const { t, d } = await ready();
    for (let i = 0; i < 5; i += 1) expect(await transcribe(t, d)).toMatchObject({ status: "ready" });
    await expectAppError(transcribe(t, d), "AI_ASSISTANT_RATE_LIMITED", RATE_LIMITED);
    expect(calls).toHaveLength(5);
  });

  test("the 21st call of a dealership in a minute", async () => {
    const { t, d } = await ready();
    const subjects = ["m1", "m2", "m3", "m4", "m5"];
    for (const subject of subjects) await addMember(t, d, subject);
    for (const subject of subjects.slice(0, 4)) {
      for (let i = 0; i < 5; i += 1) expect(await transcribe(t, d, { subject })).toMatchObject({ status: "ready" });
    }
    // guardrail-4-fixture: the per-organization limit is 20 voice notes a minute
    expect(calls).toHaveLength(20);
    await expectAppError(transcribe(t, d, { subject: "m5" }), "AI_ASSISTANT_RATE_LIMITED", RATE_LIMITED);
    // guardrail-4-fixture: the per-organization limit is 20 voice notes a minute
    expect(calls).toHaveLength(20);
  });

  test.each([
    ["empty audio", 0, "audio/webm"],
    ["1,000,001 bytes", 1_000_001, "audio/webm"],
    ["a video type", 100, "video/webm"],
    ["a wav type", 100, "audio/wav"],
  ])("%s is VALIDATION_FAILED", async (_label, bytes, mimeType) => {
    const { t, d } = await ready();
    await expectAppError(transcribe(t, d, { bytes, mimeType }), "VALIDATION_FAILED", "Record a voice note of up to about a minute.");
    expect(calls).toHaveLength(0);
  });

  test("exactly 1,000,000 bytes and a mixed-case type are accepted", async () => {
    const { t, d } = await ready();
    expect(await transcribe(t, d, { bytes: 1_000_000, mimeType: " Audio/WebM " })).toMatchObject({ status: "ready" });
  });
});

describe("availability", () => {
  test("voice is on only when the gate and the transcriber URL are both on", async () => {
    const { t, d } = await ready();
    expect(await availability(t, d)).toEqual({ enabled: true, voice: true });
    delete process.env.ASSISTANT_TRANSCRIBER_URL;
    expect(await availability(t, d)).toEqual({ enabled: true, voice: false });

    const off = await ready({ org: false });
    process.env.ASSISTANT_TRANSCRIBER_URL = TRANSCRIBER_URL;
    expect(await availability(off.t, off.d)).toEqual({ enabled: false, voice: false });
  });
});

test.each(["", "paid", undefined])("an endpoint with no self-hosted designation refuses audio before fetch (%s)",async(mode)=>{
  const {t,d}=await ready();
  vi.stubEnv("ASSISTANT_TRANSCRIBER_MODE",mode);
  expect(await availability(t,d)).toEqual({enabled:true,voice:false});
  await expectAppError(transcribe(t,d),"AI_ASSISTANT_NOT_ENABLED",NOT_ENABLED);
  expect(calls).toHaveLength(0);
});

describe("a malformed transcriber URL means not configured, and breaks nothing else", () => {
  test.each([["not a url"], ["ftp://x"], ["http://speech.internal"], ["https://user:pass@speech.internal"], ["   "], [""]])("%j", async (value) => {
    const { t, d } = await ready();
    process.env.ASSISTANT_TRANSCRIBER_URL = value;
    expect(() => getValidatedEnv()).not.toThrow();
    expect(await availability(t, d)).toEqual({ enabled: true, voice: false });
    await expectAppError(transcribe(t, d), "AI_ASSISTANT_NOT_ENABLED", NOT_ENABLED);
    expect(calls).toHaveLength(0);
    expect(logged.join("\n")).not.toContain(value.trim() || "\u0000");
  });
});
