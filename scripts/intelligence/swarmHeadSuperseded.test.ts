// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

// SCRUM-1151: only a positive finding may stop a swarm; any doubt runs it.
const load = () => import("./swarmHeadSuperseded.mjs");
const repository = "aalzriqat/Auto";
const headSha = "a".repeat(40);
const newer = "b".repeat(40);
const pull = (number: number, sha: string, change: Record<string, unknown> = {}) => ({
  number,
  state: "open",
  base: { ref: "main" },
  head: { ref: "feature/x#1", sha, repo: { full_name: repository } },
  ...change,
});

describe("swarm superseded-head decision", () => {
  const decide = async (pulls: unknown, sha = headSha) =>
    (await load()).isHeadSuperseded({ repository, headSha: sha, headBranch: "feature/x#1", pulls });

  it("is superseded when no pull request into main still has the head", async () => {
    await expect(decide([pull(1, newer), pull(2, "c".repeat(40), { state: "closed" })])).resolves.toBe(true);
  });

  it.each([
    ["an open PR at this head", [pull(1, headSha)]],
    ["a merged PR at this head beside a newer one", [pull(2, newer), pull(1, headSha, { state: "closed", merged_at: "x" })]],
    ["an empty list", []],
    ["no list", { message: "Not Found" }],
    ["an entry without a number", [pull(1, newer), { ...pull(2, newer), number: undefined }]],
    ["another base", [pull(1, newer, { base: { ref: "release" } })]],
    ["a short head sha", [pull(1, "abc")]],
    ["a deleted head repository", [pull(1, newer, { head: { ref: "feature/x#1", sha: newer, repo: null } })]],
    ["another repository", [pull(1, newer, { head: { ref: "feature/x#1", sha: newer, repo: { full_name: "other/Auto" } } })]],
    ["another branch", [pull(1, newer, { head: { ref: "other", sha: newer, repo: { full_name: repository } } })]],
    ["a full page", Array.from({ length: 100 }, (_, i) => pull(i + 1, newer))],
  ])("is not superseded with %s", async (_label, pulls) => {
    await expect(decide(pulls)).resolves.toBe(false);
  });

  it("is not superseded when the triggering head is not a full sha", async () => {
    await expect(decide([pull(1, newer)], "abc")).resolves.toBe(false);
  });
});

describe("swarm superseded-head CLI", () => {
  const event = {
    workflow_run: { head_sha: headSha, head_branch: "feature/x#1", head_repository: { full_name: repository } },
  };
  async function run(fetchImpl: (url: string, init?: RequestInit) => Promise<Response>, payload: unknown = event) {
    const files: Record<string, string> = { output: "", summary: "" };
    const lines: string[] = [];
    const result = await (await load()).checkSwarmHead({
      env: {
        GITHUB_REPOSITORY: repository, GITHUB_TOKEN: "secret-token-value",
        GITHUB_EVENT_PATH: "event", GITHUB_OUTPUT: "output", GITHUB_STEP_SUMMARY: "summary",
      },
      fetchImpl,
      readFile: () => JSON.stringify(payload),
      appendFile: (file: string, text: string) => { files[file] += text; },
      log: (line: string) => { lines.push(line); },
    });
    return { result, files, log: lines.join("\n") };
  }
  const answer = (body: unknown, status = 200) =>
    vi.fn(async () => new Response(JSON.stringify(body), { status }));

  it("asks for the encoded branch and reports a superseded head once", async () => {
    const fetchImpl = answer([pull(1, newer)]);
    const { result, files, log } = await run(fetchImpl);
    expect(result).toBe(true);
    expect(fetchImpl).toHaveBeenCalledWith(
      `https://api.github.com/repos/${repository}/pulls?state=all&base=main&head=aalzriqat:feature%2Fx%231&per_page=100`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(files.output).toBe("superseded=true\n");
    expect(files.summary).toContain("superseded");
    expect(log).toContain("superseded");
  });

  it("writes no output for a current head", async () => {
    const { result, files } = await run(answer([pull(1, headSha)]));
    expect(result).toBe(false);
    expect(files.output).toBe("");
  });

  it.each<[string, Parameters<typeof run>[0], unknown?]>([
    ["an HTTP error", answer([pull(1, newer)], 500)],
    ["a partial answer", answer([pull(1, newer)], 206)],
    ...['rel="next"', 'rel="NEXT"', 'rel="last"'].map((rel): [string, Parameters<typeof run>[0]] => [
      `a listing with a ${rel} page link`,
      async () => new Response(JSON.stringify([pull(1, newer)]), {
        status: 200, headers: { link: `<https://api.github.com/x?page=2>; ${rel}` },
      }),
    ]),
    ["a transport error", async () => { throw new Error("secret-token-value in a failure"); }],
    ["a body that is not JSON", async () => new Response("<html>", { status: 200 })],
    ["a head from another repository", answer([pull(1, newer)]),
      { workflow_run: { ...event.workflow_run, head_repository: { full_name: "other/Auto" } } }],
    ["an event without a workflow run", answer([pull(1, newer)]), {}],
  ])("treats the head as current after %s", async (_label, fetchImpl, payload) => {
    const { result, files, log } = await run(fetchImpl, payload ?? event);
    expect(result).toBe(false);
    expect(files.output).toBe("");
    expect(log).toContain("treating the head as current");
    expect(log).not.toContain("secret-token-value");
  });
});
