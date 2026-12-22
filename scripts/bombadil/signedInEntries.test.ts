// SCRUM-1177: the three command line entries of the signed-in explorer, run by
// importing them with their library stood in for. A failure must set a non-zero
// exit and never print a secret.
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  launch: vi.fn(),
  run: vi.fn(),
  resolve: vi.fn(),
}));
vi.mock("./signedInBrowser.mjs", () => ({
  launchSignedInBrowser: fake.launch,
  realLauncherDeps: { fake: true },
}));
vi.mock("./signedInRunner.mjs", () => ({ runSignedIn: fake.run }));
vi.mock("../e2ePreviewBootstrap.mjs", () => ({ resolveClerkUserId: fake.resolve }));

const exitCode = process.exitCode;
const argv = [...process.argv];
let errors: string[];
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  errors = [];
  vi.spyOn(console, "error").mockImplementation((line) => void errors.push(String(line)));
});
afterEach(() => {
  process.exitCode = exitCode;
  process.argv = [...argv];
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("launchSignedInBrowser.mjs", () => {
  it("exits 0 after a clean stop", async () => {
    fake.launch.mockResolvedValue({ orgId: "k17abc" });
    await import("./launchSignedInBrowser.mjs");
    expect(process.exitCode).toBe(0);
    expect(fake.launch.mock.calls[0]?.[1]).toEqual({ fake: true });
  });

  it("exits 1 and redacts the reason on failure", async () => {
    fake.launch.mockRejectedValue(new Error("handshake?__clerk_db_jwt=dvb_secret failed"));
    await import("./launchSignedInBrowser.mjs");
    expect(process.exitCode).toBe(1);
    expect(errors).toEqual([
      "signed-in browser failed: handshake?__clerk_db_jwt=REDACTED failed",
    ]);
  });
});

describe("runSignedInSurface.mjs", () => {
  it("takes the runner's exit code", async () => {
    fake.run.mockResolvedValue({ exitCode: 1 });
    await import("./runSignedInSurface.mjs");
    expect(process.exitCode).toBe(1);
    expect(fake.run.mock.calls[0]?.[0].root).toBe(path.resolve(__dirname, "../.."));
  });

  it("reports a crash as CANNOT_RUN and fails", async () => {
    fake.run.mockRejectedValue(new Error("boom"));
    await import("./runSignedInSurface.mjs");
    expect(process.exitCode).toBe(1);
    expect(errors[0]).toContain("CANNOT_RUN - the signed-in runner crashed: Error: boom");
  });
});

describe("resolveSeatClerkId.mjs run as a script", () => {
  const run = async () => {
    process.argv = [argv[0]!, path.join(__dirname, "resolveSeatClerkId.mjs")];
    const out: string[] = [];
    vi.spyOn(process.stdout, "write").mockImplementation((text) => {
      out.push(String(text));
      return true;
    });
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    await import("./resolveSeatClerkId.mjs");
    vi.mocked(process.stdout.write).mockRestore();
    return { out, exit };
  };

  it("prints the seat id and no secret or email", async () => {
    vi.stubEnv("E2E_APPROVER_USER", "seat@example.test");
    vi.stubEnv("CLERK_SECRET_KEY", "sk_test_secret");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "");
    fake.resolve.mockResolvedValue("user_abc");
    const { out, exit } = await run();
    expect(out).toContain('{"approverClerkUserId":"user_abc","clerkOrigin":null}\n');
    expect(out.join("")).not.toMatch(/sk_test_secret|seat@example/);
    expect(exit).not.toHaveBeenCalled();
  });

  it("exits 1 with the reason when the seat is not configured", async () => {
    vi.stubEnv("E2E_APPROVER_USER", "");
    const { out, exit } = await run();
    expect(exit).toHaveBeenCalledWith(1);
    expect(errors).toEqual(["E2E_APPROVER_USER is not set"]);
    expect(out.join("")).not.toContain("approverClerkUserId");
  });
});
