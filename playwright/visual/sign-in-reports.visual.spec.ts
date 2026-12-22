import { spawn } from "node:child_process";
import { randomInt, randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { expect, test } from "@playwright/test";
import { STAGES, type Stage } from "../fixtures/privateSignIn";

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
// Stands in for the development token the identity provider puts in URLs.
const TOKEN = `dvb_${made()}`;
const SENTINELS = [salesperson.user, salesperson.password, approver.user, approver.password, CODE, TOKEN];

/**
 * succeeds · password-refused: stays on the sign-in page · no-app-shell: fails after sign-in
 * hangs: Continue never enables after the password · fails-once: no app shell on the first attempt only
 * covered: an element showing the identifier lies over Continue
 * bounced: after sign-in, lands on URLs holding the identifier and a token, and stays off every app route
 * no-session: reaches the app, which sets no session cookie · absent: the seat is not provisioned
 */
type Behaviour = "succeeds" | "password-refused" | "no-app-shell" | "hangs" | "fails-once" | "covered" | "bounced" | "no-session" | "absent";
type Sent = { user: string; password: string; code?: string };

// Inputs are prefilled and state driven, and mirror their value into the attribute as React does.
const signInPage = (hanging: string[], covered: string[]) => `<!doctype html><title>Sign in</title><main>
<input id="identifier-field" value="stale@example.test"><input id="password-field" type="password" value="stale" hidden>
<p id="who"></p><div id="boxes" hidden></div><button type="button">Continue</button></main>
<script>
const state = { user: "", password: "" }, digits = ["", "", "", "", "", ""];
const user = document.getElementById("identifier-field"), password = document.getElementById("password-field");
const button = document.querySelector("button"), hanging = ${JSON.stringify(hanging)}, covered = ${JSON.stringify(covered)};
const send = (path, body) => fetch(path, { method: "POST", body: JSON.stringify(body), keepalive: true }).then((r) => r.json());
for (const [field, key] of [[user, "user"], [password, "password"]]) {
  field.addEventListener("input", () => {
    state[key] = field.value;
    field.setAttribute("value", field.value);
    if (key === "password") button.disabled = hanging.includes(state.user);
    if (key === "password" && covered.includes(state.user)) {
      const cover = document.body.appendChild(document.createElement("div"));
      cover.textContent = "Signing in as " + state.user;
      cover.style.cssText = "position:fixed;inset:0;background:#fff";
    }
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

async function startStandIn(behaviour: Map<string, Behaviour>) {
  const received: Sent[] = [];
  const codes = new Map<string, number>();
  const seatsThat = (what: Behaviour) => [...behaviour].filter(([, value]) => value === what).map(([user]) => user);
  const answer = (sent: Sent) => {
    const known = [salesperson, approver].find((a) => a.user === sent.user && a.password === sent.password);
    if (!known || behaviour.get(known.user) === "password-refused") return {};
    if (sent.code === undefined) return { challenge: true };
    if (sent.code !== CODE) return {};
    const attempt = (codes.get(known.user) ?? 0) + 1;
    codes.set(known.user, attempt);
    const does = behaviour.get(known.user);
    if (does === "bounced") return { next: `/elsewhere?__clerk_db_jwt=${TOKEN}&who=${known.user}` };
    const works = does === "succeeds" || does === "no-session" || (does === "fails-once" && attempt > 1);
    const cookieless = does === "no-session" ? "?cookieless" : "";
    return { next: works ? `/org1/dashboard${cookieless}` : "/org2/dashboard" };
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
      if (url.pathname.startsWith("/org") && url.search !== "?cookieless") response.setHeader("set-cookie", "__session=stand-in; Path=/");
      if (url.pathname === "/sign-in") response.end(signInPage(seatsThat("hangs"), seatsThat("covered")));
      // Keeps changing its URL, so a navigation wait has something to list.
      else if (url.pathname === "/elsewhere") response.end(`<title>Moving</title><script>setInterval(() => history.pushState(0, "", location.search + "&t=" + Date.now()), 2000)</script>`);
      else response.end(url.pathname === "/org1/dashboard" ? appPage(true, salesperson.user + approver.user) : appPage(false, approver.user));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { server, received, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

async function runSignIn(run: Run, baseURL: string, cwd: string): Promise<string> {
  const { config, retries, timeout = 25_000 } = run;
  // Temporary files land inside the searched folder, so anything left behind is found.
  const temp = path.join(cwd, "temp");
  await mkdir(temp);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    CI: "1",
    TMPDIR: temp,
    TEMP: temp,
    TMP: temp,
    PLAYWRIGHT_BASE_URL: baseURL,
    PLAYWRIGHT_SKIP_WEBSERVER: "1",
    PLAYWRIGHT_HTML_OUTPUT_DIR: path.join(cwd, "html"),
    PLAYWRIGHT_JSON_OUTPUT_FILE: path.join(cwd, "results.json"),
    E2E_LOGIN_USER: salesperson.user,
    E2E_LOGIN_PASSWORD: salesperson.password,
    E2E_APPROVER_USER: run.behaviour[1] === "absent" ? "" : approver.user,
    E2E_APPROVER_PASSWORD: run.behaviour[1] === "absent" ? "" : approver.password,
    E2E_LOGIN_VERIFICATION_CODE: CODE,
    // The mark of the private run, set on a run that does report: it must refuse.
    ...(run.direct ? { E2E_PRIVATE_SIGN_IN_DIR: temp } : {}),
  };
  const args = [path.join(repoRoot, "node_modules/@playwright/test/cli.js"), "test", "-c", path.join(repoRoot, config),
    "--project=setup", `--retries=${retries}`, `--timeout=${timeout}`, `--output=${path.join(cwd, "results")}`];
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

type Run = {
  name: string; config: string; retries: number; behaviour: [Behaviour, Behaviour]; expected: string[];
  says: (Stage | "refused")[]; timeout?: number; direct?: boolean;
};

const runs: Run[] = [
  { name: "one seat hangs", config: "playwright.config.ts", retries: 0,
    behaviour: ["succeeds", "hangs"], expected: ["passed", "failed"], says: ["password-step"] },
  { name: "one seat is refused", config: "playwright.scenarios.config.ts", retries: 0,
    behaviour: ["password-refused", "succeeds"], expected: ["failed", "passed"], says: ["password-step"] },
  { name: "passes on retry", config: "playwright.config.ts", retries: 1,
    behaviour: ["fails-once", "no-app-shell"], expected: ["failed then passed", "failed then failed"], says: ["app-did-not-open"] },
  // Long enough for the navigation wait to give up by itself and list what it saw.
  { name: "covered button and token in the URL", config: "playwright.config.ts", retries: 0, timeout: 60_000,
    behaviour: ["covered", "bounced"], expected: ["failed", "failed"], says: ["password-step", "app-did-not-open"] },
  { name: "no session saved, approver not provisioned", config: "playwright.config.ts", retries: 0,
    behaviour: ["no-session", "absent"], expected: ["failed", "skipped"], says: ["session-not-saved"] },
  { name: "private run started by hand", config: "playwright.config.ts", retries: 0, direct: true,
    behaviour: ["succeeds", "succeeds"], expected: ["failed", "failed"], says: ["refused"] },
];

for (const run of runs) {
  test(`sign-in values stay out of test reports: ${run.name} (${run.config})`, async () => {
    test.setTimeout(240_000);
    const cwd = await mkdtemp(path.join(os.tmpdir(), "sign-in-reports-"));
    const standIn = await startStandIn(new Map([[salesperson.user, run.behaviour[0]], [approver.user, run.behaviour[1]]]));
    try {
      const output = await runSignIn(run, standIn.url, cwd);
      const report = JSON.parse(await readFile(path.join(cwd, "results.json"), "utf8")) as { suites: Suite[] };
      const statuses = Object.fromEntries(report.suites.flatMap(outcomes));
      // The form was really driven: the server saw each seat's exact values, so an early failure cannot pass.
      for (const [seat, behaviour] of [[salesperson, run.behaviour[0]], [approver, run.behaviour[1]]] as const) {
        if (behaviour === "absent") continue;
        if (run.direct) {
          expect(standIn.received, "nothing was typed").toEqual([]);
          continue;
        }
        expect(standIn.received, behaviour).toContainEqual(expect.objectContaining(seat));
        // All six code boxes were filled, in order, wherever the flow gets that far.
        if (behaviour !== "hangs" && behaviour !== "password-refused" && behaviour !== "covered") {
          expect(standIn.received, behaviour).toContainEqual({ ...seat, code: CODE });
        }
      }
      const left = await readdir(path.join(cwd, "temp"));
      expect(left.filter((name) => name.startsWith("private-sign-in-")), "the private folders are gone").toEqual([]);
      const files = await producedFiles(cwd);
      expect(files.some(([name]) => name.includes("index.html#")), "the HTML report data was searched").toBe(true);
      const leaks = [...files, ["console output", Buffer.from(output)] as [string, Buffer]]
        // The saved session is a credential file by design; it is never published.
        .filter(([name]) => !name.replaceAll("\\", "/").startsWith("playwright/.auth/"))
        .flatMap(([name, data]) => SENTINELS.filter((value) => data.includes(value)).map((value) => `${value} in ${name}`));
      expect.soft(leaks).toEqual([]);
      for (const what of run.says) {
        const text = what === "refused" ? "only starts with no reporter" : `Sign-in failed: ${STAGES[what]}.`;
        expect(output).toContain(text);
      }
      expect([statuses.authenticate, statuses["authenticate the approver"]], output).toEqual(run.expected);
    } finally {
      standIn.server.close();
      await rm(cwd, { recursive: true, force: true });
    }
  });
}
