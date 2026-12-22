import { spawn } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { expect, test } from "@playwright/test";

/**
 * Keep sign-in values out of test reports. Runs the real auth setup, with the real configs and
 * reporters, against a local stand-in sign-in page, then searches everything the run produced.
 */
const repoRoot = path.resolve(__dirname, "../..");
// Made up per run: a fixed value would be in this file, and so in any commit or diff text a report carries.
const made = () => randomUUID().slice(0, 8);
// Mixed case and `+` must arrive exactly as given.
const account = (seat: string) => ({ user: `Zq.${seat}+${made()}@Example.test`, password: ["Zq+", seat, "-", made()].join("") });
const salesperson = account("One");
const approver = account("Two");
const CODE = String(randomInt(100_000, 1_000_000));
const SENTINELS = [salesperson.user, salesperson.password, approver.user, approver.password, CODE];

/**
 * succeeds · password-refused: stays on the sign-in page · no-app-shell: fails after sign-in
 * hangs: Continue never enables after the password · fails-once: no app shell on the first attempt only
 */
type Behaviour = "succeeds" | "password-refused" | "no-app-shell" | "hangs" | "fails-once";
type Sent = { user: string; password: string; code?: string };

// Inputs are prefilled and state driven, and mirror their value into the attribute as React does.
const signInPage = (hanging: string[]) => `<!doctype html><title>Sign in</title><main>
<input id="identifier-field" value="stale@example.test"><input id="password-field" type="password" value="stale" hidden>
<p id="who"></p><div id="boxes" hidden></div><button type="button">Continue</button></main>
<script>
const state = { user: "", password: "" }, digits = ["", "", "", "", "", ""];
const user = document.getElementById("identifier-field"), password = document.getElementById("password-field");
const button = document.querySelector("button"), hanging = ${JSON.stringify(hanging)};
const send = (path, body) => fetch(path, { method: "POST", body: JSON.stringify(body), keepalive: true }).then((r) => r.json());
for (const [field, key] of [[user, "user"], [password, "password"]]) {
  field.addEventListener("input", () => {
    state[key] = field.value;
    field.setAttribute("value", field.value);
    if (key === "password") button.disabled = hanging.includes(state.user);
    send("/typed", state);
  });
}
const boxes = document.getElementById("boxes");
digits.forEach((_, index) => {
  const box = document.createElement("input");
  box.inputMode = "numeric"; box.maxLength = 1;
  box.addEventListener("input", async () => {
    digits[index] = box.value;
    boxes.children[index + 1]?.focus();
    if (digits.join("").length === 6) {
      const reply = await send("/check", { ...state, code: digits.join("") });
      if (reply.next) location.assign(reply.next);
    }
  });
  boxes.append(box);
});
button.addEventListener("click", async () => {
  if (password.hidden) { password.hidden = false; return; }
  if ((await send("/check", state)).challenge) {
    boxes.hidden = false;
    document.getElementById("who").textContent = "Signing in as " + state.user;
  }
});
</script>`;

function appPage(shell: boolean, user: string): string {
  const account = `<p>Signed in as ${user}</p><input aria-label="Account" value="${user}">`;
  return `<!doctype html><title>App</title>${shell ? "<header>App</header>" : ""}<main>${account}</main>`;
}

async function startStandIn(behaviour: Record<string, Behaviour>) {
  const received: Sent[] = [];
  const codes: Record<string, number> = {};
  const hanging = Object.keys(behaviour).filter((user) => behaviour[user] === "hangs");
  const answer = (sent: Sent) => {
    const known = [salesperson, approver].find((a) => a.user === sent.user && a.password === sent.password);
    if (!known || behaviour[sent.user] === "password-refused") return {};
    if (sent.code === undefined) return { challenge: true };
    if (sent.code !== CODE) return {};
    codes[sent.user] = (codes[sent.user] ?? 0) + 1;
    const works = behaviour[sent.user] === "succeeds" || (behaviour[sent.user] === "fails-once" && codes[sent.user] > 1);
    return { next: works ? "/org1/dashboard" : "/org2/dashboard" };
  };
  const server = http.createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      if (request.method === "POST") {
        const sent = JSON.parse(body) as Sent;
        received.push(sent);
        response.end(JSON.stringify(url.pathname === "/check" ? answer(sent) : {}));
        return;
      }
      response.setHeader("content-type", "text/html");
      if (url.pathname === "/sign-in") response.end(signInPage(hanging));
      else response.end(url.pathname === "/org1/dashboard" ? appPage(true, salesperson.user + approver.user) : appPage(false, approver.user));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, received, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

async function runSignIn(config: string, retries: number, baseURL: string, cwd: string): Promise<string> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CI: "1",
    PLAYWRIGHT_BASE_URL: baseURL,
    PLAYWRIGHT_SKIP_WEBSERVER: "1",
    PLAYWRIGHT_HTML_OUTPUT_DIR: path.join(cwd, "html"),
    PLAYWRIGHT_JSON_OUTPUT_FILE: path.join(cwd, "results.json"),
    E2E_LOGIN_USER: salesperson.user,
    E2E_LOGIN_PASSWORD: salesperson.password,
    E2E_APPROVER_USER: approver.user,
    E2E_APPROVER_PASSWORD: approver.password,
    E2E_LOGIN_VERIFICATION_CODE: CODE,
  };
  const args = [path.join(repoRoot, "node_modules/@playwright/test/cli.js"), "test", "-c", path.join(repoRoot, config),
    "--project=setup", `--retries=${retries}`, "--timeout=25000", `--output=${path.join(cwd, "results")}`];
  const child = spawn(process.execPath, args, { cwd, env });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  await new Promise((resolve) => child.on("close", resolve));
  return output;
}

/** Entries of a zip archive, read from its central directory. */
function unzip(zip: Buffer): Buffer[] {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const entries: Buffer[] = [];
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < zip.readUInt16LE(end + 10); i++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const local = zip.readUInt32LE(at + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    entries.push(method === 0 ? data : zlib.inflateRawSync(data));
    at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

/** A file, plus whatever it carries: zip members and base64 encoded archives. */
function contents(name: string, data: Buffer): [string, Buffer][] {
  const found: [string, Buffer][] = [[name, data]];
  if (data.subarray(0, 2).toString() === "PK") {
    unzip(data).forEach((entry, i) => found.push(...contents(`${name}!${i}`, entry)));
  } else {
    for (const [i, match] of [...data.toString("latin1").matchAll(/base64,(UEsDB[A-Za-z0-9+/=]+)/g)].entries()) {
      found.push(...contents(`${name}#${i}`, Buffer.from(match[1], "base64")));
    }
  }
  return found;
}

async function producedFiles(dir: string): Promise<[string, Buffer][]> {
  const names = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = names.filter((entry) => entry.isFile());
  const read = await Promise.all(files.map(async (entry) => {
    const file = path.join(entry.parentPath, entry.name);
    return contents(path.relative(dir, file), await readFile(file));
  }));
  return read.flat();
}

type Suite = { suites?: Suite[]; specs?: { title: string; tests: { results: { status: string }[] }[] }[] };
const outcomes = (suite: Suite): [string, string][] => [
  ...(suite.specs ?? []).map((spec): [string, string] => [spec.title, spec.tests[0].results.map((r) => r.status).join(" then ")]),
  ...(suite.suites ?? []).flatMap(outcomes),
];

const runs: { name: string; config: string; retries: number; behaviour: [Behaviour, Behaviour]; expected: string[] }[] = [
  { name: "one seat hangs", config: "playwright.config.ts", retries: 0,
    behaviour: ["succeeds", "hangs"], expected: ["passed", "failed"] },
  { name: "one seat is refused", config: "playwright.scenarios.config.ts", retries: 0,
    behaviour: ["password-refused", "succeeds"], expected: ["failed", "passed"] },
  { name: "passes on retry", config: "playwright.config.ts", retries: 1,
    behaviour: ["fails-once", "no-app-shell"], expected: ["failed then passed", "failed then failed"] },
];

for (const run of runs) {
  test(`sign-in values stay out of test reports: ${run.name} (${run.config})`, async () => {
    test.setTimeout(240_000);
    const cwd = await mkdtemp(path.join(os.tmpdir(), "sign-in-reports-"));
    const standIn = await startStandIn({ [salesperson.user]: run.behaviour[0], [approver.user]: run.behaviour[1] });
    try {
      const output = await runSignIn(run.config, run.retries, standIn.url, cwd);
      const report = JSON.parse(await readFile(path.join(cwd, "results.json"), "utf8")) as { suites: Suite[] };
      const statuses = Object.fromEntries(report.suites.flatMap(outcomes));
      // The form was really driven: the server saw each seat's exact values, so an early failure cannot pass.
      for (const [seat, behaviour] of [[salesperson, run.behaviour[0]], [approver, run.behaviour[1]]] as const) {
        expect(standIn.received, behaviour).toContainEqual(expect.objectContaining(seat));
        // All six code boxes were filled, in order, wherever the flow gets that far.
        if (behaviour !== "hangs" && behaviour !== "password-refused") {
          expect(standIn.received, behaviour).toContainEqual({ ...seat, code: CODE });
        }
      }
      const files = await producedFiles(cwd);
      expect(files.some(([name]) => name.includes("index.html#")), "the HTML report data was searched").toBe(true);
      const leaks = [...files, ["console output", Buffer.from(output)] as [string, Buffer]]
        // The saved session is a credential file by design; it is never published.
        .filter(([name]) => !name.replaceAll("\\", "/").startsWith("playwright/.auth/"))
        .flatMap(([name, data]) => SENTINELS.filter((value) => data.includes(value)).map((value) => `${value} in ${name}`));
      expect.soft(leaks).toEqual([]);
      expect([statuses.authenticate, statuses["authenticate the approver"]], output).toEqual(run.expected);
    } finally {
      standIn.server.close();
      await rm(cwd, { recursive: true, force: true });
    }
  });
}
