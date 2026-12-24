// `node --import` preload for running the trusted PR gate CLI as a real process:
// GitHub's API is answered in memory, so nothing reaches the network.
// Node strips the types itself, so only erasable syntax may be used here.
export {};

type GateRecord = {
  id: number;
  name: string;
  head_sha: string;
  status: string;
  conclusion: string;
  app: { slug: string };
};

const headSha = "a".repeat(40);
const testedSha = "b".repeat(40);
const STUB_PR = {
  number: 42,
  state: "open",
  changed_files: 1,
  base: { ref: "main", sha: "c".repeat(40) },
  head: { sha: headSha, repo: { full_name: "aalzriqat/Auto" } },
};

const gateRecord = (id: number): GateRecord => ({
  id,
  name: "authenticated-pr-e2e",
  head_sha: headSha,
  status: "completed",
  conclusion: "failure",
  app: { slug: "github-actions" },
});
const records: GateRecord[] = [];
// A created record that is never listed or readable makes the gate refuse.
const unlisted = Boolean(process.env.STUB_UNLISTED_RECORD);

function answer(route: string, method: string | undefined, body: Partial<GateRecord> | undefined): unknown {
  if (route.endsWith("/check-runs") && method === "GET") return { check_runs: records };
  if (route.endsWith("/check-runs") && method === "POST") {
    const created: GateRecord = { ...gateRecord(99), ...body };
    if (!unlisted) records.push(created);
    return created;
  }
  if (/\/check-runs\/\d+$/.test(route))
    return Object.assign(records.find((record) => route.endsWith(`/${record.id}`)) ?? {}, body);
  if (route.endsWith("/pulls/42/files")) return [{ filename: "app/page.tsx" }];
  if (route.endsWith("/git/ref/pull/42/merge")) return { object: { sha: testedSha } };
  if (route.endsWith("/pulls/42")) return STUB_PR;
  throw new Error("Unexpected API route");
}

globalThis.fetch = async (input, init) => {
  const body = init?.body ? (JSON.parse(String(init.body)) as Partial<GateRecord>) : undefined;
  return Response.json(answer(new URL(String(input)).pathname, init?.method, body));
};

// Stands for a failure recorded before the gate settles its verdict.
if (process.env.STUB_PRIOR_EXIT_CODE) process.exitCode = Number(process.env.STUB_PRIOR_EXIT_CODE);
