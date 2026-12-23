# Bombadil signed-out explorer (SCRUM-1005)

[Bombadil](https://antithesishq.github.io/bombadil/) is a property-based testing tool for web UIs. It opens a real
Chrome, picks actions at random (click, type, scroll, back, reload), and after every step checks the properties
written in `public-surface.spec.ts`. The first slice covers the signed-out pages; the signed-in slice (one run per role) is described further down.

## What it is good for here, and what it is not

- Good for: crashes and console errors on public pages, HTTP error responses, `<html lang>` and `dir` agreeing after
  the language toggle, a visitor never leaving the public route list, and literal `NaN`, `undefined` or
  `[object Object]` on screen. It finds paths nobody scripted.
- No console-error or HTTP-error pattern is tolerated in this slice: the two default properties (`noConsoleErrors`,
  `noHttpErrorCodes`) are used unchanged, with no allowlist.
- `noBrokenValueText` matches the plain word "undefined" in page copy as well as a broken value, so a hit needs a
  human look before it is called a defect.
- Not good for money. It sees the rendered screen only. It cannot read the ledger, the journal or any Convex state, so it
  never certifies an accounting or deal number. Money and permission rules stay with backend Vitest tests and the
  SCRUM-486 matrix.
- Random exploration is not reproducible from a seed. `--reproduce <trace>` replays a recorded run on a best-effort
  basis and fails when the page diverges. A violation is only real once you have reproduced it by hand or by replay.
- It is a screen-level, unscripted explorer. It does not replace the scripted E2E suite or the screen audit.

## Where it sits among the three bug hunters (SCRUM-760)

SCRUM-760 requires three hunters at every change: scripted E2E, screen audit (roles x EN/AR x phone/desktop), and an
unscripted explorer swarm (Jev). Bombadil is a second unscripted explorer next to the Jev swarm. Scenarios it finds
are recorded with `source.hunter: "explorer"`. This slice is advisory and signed-out only, so it does not satisfy
the three-hunter gate by itself. Nothing here says AutoFlow is ready for the pilot.

## Run it

Bombadil 0.8.0 ships Linux x64, Linux arm64 and macOS arm64 binaries. There is no Windows binary, so on Windows use
WSL or Docker. The runner refuses on any other platform (`CANNOT_RUN`, exit 1).

1. Serve a local production build on `127.0.0.1:3000` (`pnpm build && pnpm start`) against a disposable backend.
   The explorer types random text into public forms (contact form, chat widget), so never point it at a shared
   or production deployment.
2. `pnpm run bombadil:public`

Entry points. The runner makes five separate Bombadil runs, one per entry point, each with its own
`trace-<slug>.bin` and `run-<slug>.log`: `/` (home), `/marketplace/cars`, `/contact`, `/privacy`, `/terms`. The origin
given to Bombadil may carry a path; exploration then stays on that origin's scheme, host and port, so a run can still
follow links to other public pages. Bare `/marketplace` has no page (it returns 404), so the marketplace entry is
`/marketplace/cars`. The total time is split evenly across the five entries, with a floor of 10 seconds per entry (so
a total below 50 seconds still spends 10 seconds on each).

Options (environment or flags): `BOMBADIL_BASE_URL` / `--base-url` (default `http://127.0.0.1:3000`),
`BOMBADIL_TIME_LIMIT` / `--time-limit` (total, default `5m`), `BOMBADIL_OUT_DIR` / `--out-dir` (default
`test-results/bombadil`), `BOMBADIL_MIN_STATES` / `--min-states` (per entry, default 10),
`--allow-host <host>` (names one non-loopback host explicitly), `BOMBADIL_BIN` / `--bombadil-bin <path>`, and
`BOMBADIL_NO_SANDBOX=1` (adds `--no-sandbox`; off by default; only for a container that runs Chrome as root, never set
in CI). No other flag exists: an unknown flag, or a flag without a value, is a `CANNOT_RUN` verdict
(`bad arguments: ...`), and nothing is passed through to Bombadil.

Verdict. `PASS` only when every entry exits 0, leaves a readable trace, and has at least the minimum number of parsed
states on the target origin (and so at least one on-origin state). States on another origin are not counted toward
the minimum; they are recorded per entry as `offOriginStates` but do not change the verdict, because Clerk's
dev-instance handshake may legitimately pass through a Clerk domain. Any entry exiting 2 (property
violation) gives `FAIL` naming the entry and the properties. Any other failure gives `CANNOT_RUN`: the platform has no
binary; the host is not loopback and not named with `--allow-host`; the host ends in `autoflowdealer.com`,
`convex.cloud`, `convex.site` or `vercel.app` (never allowed); `GET /api/health` is not 200; the binary cannot start;
an entry exits 1; or an entry explored too few states. If a violation and a `CANNOT_RUN` cause occur together, `FAIL`
wins and the other causes are still listed. There is no skip path. Only `PASS` exits 0.

Container recipe (Windows or any host without the binary). Use Node 22 on Debian with `chromium` and `ca-certificates`
installed (without CA certificates Chrome's DevTools handshake fails). Mount the worktree read-only, mount a writable
directory for `BOMBADIL_OUT_DIR`, make the app reachable at `127.0.0.1:3000` inside the container (for example
`socat` to `host.docker.internal:3000`), and run `BOMBADIL_NO_SANDBOX=1 node scripts/bombadil/runPublicSurface.mjs`.
`pnpm` links `@antithesishq/bombadil` into `node_modules` through a junction on Windows, so mount the real package
directory over that path.

Where the code lives: `scripts/bombadil/runPublicSurface.mjs` is only the command line entry (it runs
unconditionally and exits 1 on any crash); the runner is the library `scripts/bombadil/runner.mjs`, with the verdict
rules in `verdict.mjs` and the trace readers in `trace.mjs`. The entry has no "am I the main module" test, so reaching
it through a symlink or junction still runs it.

In CI: `.github/workflows/bombadil-explorer.yml` (push to main, nightly, manual). It is advisory because it is not in
branch protection, but nothing is `continue-on-error`. It has no pull request trigger, starts a disposable local Convex
backend, and runs the explorer in a step whose environment holds no secret. The explorer process still runs as the
same user as the app server, and that server holds the Clerk dev-instance secret, so this is a clean environment, not
isolation from that secret.

## Read a result

- `test-results/bombadil/verdict.json`: `PASS`, `FAIL` or `CANNOT_RUN`, with the reason, the violations
  (`entry: property`), the problems, and per entry the exit code, on-origin state count, `offOriginStates`, distinct pathnames reached and
  violated property names.
- `bombadil trace test-results/bombadil/trace-<slug>.bin --json`: one JSON object per state.
  `--screenshots <dir>` exports each state's screenshot.
- `bombadil browser inspect` for interactive inspection, and `bombadil browser test --reproduce trace.bin <origin>` to
  replay (see `bombadil --help`).

## A violation becomes a permanent regression scenario

1. Reproduce it (replay or by hand). A violation that does not reproduce is recorded as such, not fixed blindly.
2. File a SCRUM bug.
3. Write a failing-first test at the lowest level that catches it: money or permission rule, a backend Vitest test plus
   a SCRUM-486 matrix row; screen-only, a Playwright replay under `playwright/tests/`.
4. Add `regression/scenarios/<domain>/<id>.scenario.json` bound to that test with `source.hunter: "explorer"` and a
   `runId` such as `bombadil-<run>` (schema `scripts/regression/scenarioRecord.ts`; check with
   `pnpm test:regression-library`).
5. Fix the defect. The record stays active.

No record is added for Bombadil itself in this slice: an active browser record must bind a Playwright spec, and a
`candidate` record makes the nightly full tier fail with `CANDIDATE_RECORDS_ARE_NOT_EXECUTED`.

## Signed-in explorer (SCRUM-1177)

The second slice explores the real app once per product role (OWNER, MANAGER, SALES, RECEPTION, ACCOUNTANT,
SENIOR_ACCOUNTANT). Spec: `signed-in-surface.spec.ts`. Rules: `scripts/bombadil/signedInRules.ts`. Workflow:
`.github/workflows/bombadil-explorer-signed-in.yml` (on push to main, nightly and manual, main only; one job per role; advisory).

The seeded deals (SCRUM-1178). After the bootstrap, `scripts/e2eDealSeed.mjs` makes one cash and one financed deal and
writes their page addresses to a file on the runner. Both are sale pages: the financed deal is finalized, and its
application page only redirects to the sale. The runner takes that file as `--deals`. If it is missing, broken
or belongs to another organisation, every role is CANNOT_RUN. There is no run without the deals.

When it runs on push. Two roles run at a time, so a run takes up to an hour and holds fewer of the runners that the
required checks share. A started run is left to finish when the next change merges, and only the newest waiting run
follows it. So under frequent merges some commits get no run of their own. A red run may come from any change since the
last finished run, or from an older defect that earlier random runs did not reach.

How a role is set up. The job gives each role its own disposable local Convex backend, moves the approver seat to
the role with `scripts/e2ePreviewBootstrap.mjs --set-role approver <ROLE>`, and attests the seat with
`--assert-hunt OWNER <ROLE>` (the same check the role audit makes). The existing E2E auth setup then signs that seat in
through the real Clerk UI and writes `playwright/.auth/approver.json`. `scripts/bombadil/signedInBrowser.mjs` starts
Chrome with `--remote-debugging-port`, loads that cookie and localStorage state into it over CDP, opens the dashboard to
prove the session, and disconnects. The runner then opens each entry page and runs
`bombadil browser test-external --remote-debugger http://127.0.0.1:9222` against that tab. The state file is a
credential: it is never uploaded, never logged, and is deleted by an always() step. The explorer step holds no secret.

A role that may open deals starts on the two seeded deal pages, so the money rules see them before anything has been
clicked. The other entry points come from the screen-audit guard table (`playwright/fixtures/screenAuditRoutes.ts`): the
dashboard (which redirects per role), then deals, sales, accounting, reports, vehicles and leads that the role may open.
Up to two routes the role may NOT open are added as probes, so the guard has to show "Access Not Allowed" on them.
The time (default 8 minutes per role) is split across the entries.

Time to render (SCRUM-1178). Bombadil acts every few tens of milliseconds, which throws pages away before their queries
answer. So a page is first only held (a 250 ms `settle` action) until it is 3 seconds old, counted again after a
client-side route change. A deal page is also held until its header is rendered and its money overview is no longer
loading, at most 20 seconds, so a page that hangs is still explored. After that the run clicks and types, and leaving
(back, forward, reload, navigation) is about one action in ten. Holding stays on offer then, rarely, so a page with no
control and no history still has an action. Escaping a page that is off limits never waits, and the properties are
checked on every state, loading ones included.

Another origin, the Clerk handshake host included, counts as off limits. Bombadil keeps only `back` there, so a foreign
page with no history ends the entry with `no actions available`; the recorded `staysOnAppOrigin` violation still makes it
a FAIL (the Clerk host is allowed by that property, so there it would be CANNOT_RUN).

The tab history is cleared after the session is set up and after each entry page is opened (CDP
`Page.resetNavigationHistory`), so `back` cannot reach the session probe (`/api/health`) or an earlier entry's pages.

Run locally: only the pure rules and the runner logic (`pnpm exec vitest run scripts/bombadil`). The signed-in app
cannot run on a developer machine (no Clerk secret, by design), so a real signed-in run happens in CI only.
`pnpm bombadil:signed-in --role <ROLE> --attestation <file> --seat-clerk-id <file> --deals <file>` is the CI command.

Properties (the defaults are Bombadil's own and have no rule here; the origin rule is in `signedInSafety.ts`, the other
rules in `signedInRules.ts` and `surfaceRules.ts`, all unit-tested):

- Defaults, with no allowlist: `noUncaughtExceptions`, `noUnhandledPromiseRejections`, `noConsoleErrors`,
  `noHttpErrorCodes`.
- `htmlDirectionMatchesLanguage`, `noBrokenValueText` (shared with the signed-out slice).
- `sessionNeverLost`: never on `/sign-in` or `/sign-up`.
- `staysOnAppOrigin`: only the app origin, plus exactly this instance's Clerk frontend host (derived from the
  publishable key, which is base64 of `<host>$`; `clerkFrontendOrigin`), which a development instance uses to refresh the
  60-second session cookie on a full page load. Another Clerk instance's host is refused. The first real run will show
  whether the handshake host is the frontend API host as assumed.
- `roleNeverSeesForbiddenMoney` (`MONEY_RULES`, each element checked against its component and the server query):
  a role without `view:finance` never renders the deal overview (`deal-financial-overview`, sale price, costs, customer
  paid, net profit...), because the server serves `money: null` without it (`canSeeMoney` in `cockpitProjection.ts` and
  `sales.ts`, pinned by a drift test); a role without `view:cost_price` never renders the cost basis, preparation or a
  net profit figure; a role without `view:commissions` never renders the commissions row or a net profit figure. The
  net profit figure is read from the headline every deal page has (`deal-net-profit`; a cash sale page has no overview)
  and from the financed overview's row (`overview-net-profit`). The commissions rule is **unexercised today**: the only
  role without `view:commissions` (RECEPTION) holds no `view:sales` and cannot open a deal. It is kept so it bites the
  day a role with `view:sales` lacks it.
- `roleRespectsRouteGuards`: a screen the role may not open holds none of its content in any state and shows the denial
  heading (English or Arabic) within 10 seconds, unless the run has left that screen by then.
- `staysInAttestedOrganisation`: no page whose first path segment is another organisation's id. States there do not
  count toward the minimum or the required screens.
- `runWasConfigured`: the spec got its role from the runner. Without one it fails rather than pass vacuously.
- Clicks never reach sign out, the Clerk user and organisation menus ("Manage account", "Add account", their Arabic
  labels), account or organisation deletion, billing or checkout, or another origin (`leavesSignedInSafeArea`). A Clerk
  fingerprint (`cl-` class or id) is refused, and while a Clerk popover or modal is open no click is offered at all (a
  click fingerprint carries no class names, so "inside Clerk's UI" is decided per state) and the run leaves the page. The
  shared dev Clerk user `E2E_APPROVER_USER` is not disposable. Random form input against the disposable backend is intended.
- The session must be the approver seat itself: the browser host reports the Clerk user id of the signed-in session and
  the runner compares it with the seat's Clerk id (`scripts/bombadil/resolveSeatClerkId.mjs`); the organisation alone is
  not enough because both seeded seats share it.
- Every wait is bounded: Bombadil (time limit plus 90 s), the trace dump (60 s) and the debugger calls (10 s). A timeout
  is CANNOT_RUN and `verdict.json` is still written.

**Not explored, on purpose** (each can change the seat's own membership, role or organisation mid-run):

- The organisation switcher: adding, renaming and switching organisation. Its items are refused by label in English and
  Arabic (`signedInSafety.test.ts` reads the product's wording), and while its menu or dialog is open nothing is offered
  and the run leaves the page.
- The team page (`/team`): adding, removing and re-roling members, creating, editing and deleting roles, syncing role
  permissions, commission rates and lead auto-assignment. Links to it are refused; a role that may open it gets no
  action there except leaving. A role denied it still has its denial checked.
- The billing page (`/settings/billing`) and the upgrade request.

What is published. The repository is public, so the artifact and the job log are too. Only `verdict.json` is uploaded;
every string in it is redacted and page paths carry no query or hash. Run logs, `browser.log`, the raw traces and the
sign-in, seeding and app logs stay on the runner and go with it, so the job log shows exit codes, counts and the
violation details below only; no redacted trace copy is written. `redactSensitive` is a deny list (session parameters with their Clerk suffixes, bearer
tokens, JWTs, `dvb_` values, email addresses): defence in depth, not a licence to publish raw text.

Two copies exist because a spec runs in a restricted runtime: `ROLE_PERMISSIONS` copies `DEFAULT_ROLE_TEMPLATES`
(`signedInRules.test.ts` fails on drift) and `MONEY_RULES` ids are checked against the component sources. The route
guard table is imported, not copied, because that file has no imports.

### Violation details

Each entry has `violationDetails`, and the job log repeats them one per line. They are for telling a real defect from an
explorer artefact, and no verdict reads them. Everything in them comes from a fixed list (`violationDetail.mjs`): the
property, the state number, milliseconds since the entry started, the route with ids replaced (`/:org/leads/:id`), the
route of the state before, the kind of the last action (never its target or text), and whether the page had settled. A
missing value reads `unknown`. States that differ only in time are counted once (`occurrences`); each property keeps five
different details per entry and `violationDetailsOmitted` counts the rest.

- `roleRespectsRouteGuards` adds which half failed (`content-on-screen`, or `no-denial-within-10s`), the denial heading
  and stray content on this state and the one before, the count per selector, and `data-testid` values that are only
  lowercase words and dashes. A test id built from lowercase words in the data would pass that filter, even several of
  them (`ahmad-haddad`). `no-denial-within-10s` can appear beside `denied: true`, because Bombadil checks the deadline
  before it evaluates the state.
- `noConsoleErrors` adds how many messages there were and, for each, a kind and a short hash. A message that starts
  with a label our own code gives `console.error` reads `app <file> "<label>"`: the labels are read from `app`,
  `components`, `lib` and `hooks` when the run happens (`consoleLabels.mjs`; literal text of 8 characters or more, up to
  three files per label, longest label first), and both the files and the label come from the source, never from the
  message. `console.error(error)` has no label, and a library that happened to start a message with one of ours would be
  put under our file. The other kinds are React error number, hydration, failed resource, Convex function and error
  class (the function is named only when its module is a file under `convex/`; also when the error object itself was
  printed, `Error: [CONVEX ...` or `ConvexError: [CONVEX ...`), uncaught error class, or
  `unclassified`; their hash covers only whole common error words of three letters or more, so no part of an id reaches
  it and it cannot confirm a guessed name or number. **The rest of the message is lost**: two different errors built from the same common words
  share a hash, an `unclassified` one says only that it happened, and Bombadil itself keeps only the first line of each
  message, so a Convex error's class on the second line is usually gone.
- If the trace is not shaped as expected, the entry's detail is `{"property":"unavailable"}`. The verdict does not
  change.

**Content left over from the page before.** The browser changes the address before the Next App Router renders, so after
Back the previous, permitted page can still be on screen under a guarded address while the router fetches the new one.
The route-guard rule does not blame the guarded route for it (`signedInCarryOver.ts`). An element is excused only when
all of this holds: it is the same DOM node that was on screen under an address this role may open, in this document; its
markup and the values of its controls are unchanged; it never appeared or changed under a guarded address; and the address
has been guarded for less than 5 seconds. Everything else is a violation at once, and the denial is still required within
10 seconds. The page watches its own DOM (a `MutationObserver` that only reads) so that content rendered between two
captured states is known too; a new document starts with nothing remembered. Each entry counts the states that excused
something (`carriedOverStates`) and a guard detail says how many elements (`guard.carriedContent`).

A live update on the old page during that moment (a new row, a changed figure) still reads `content-on-screen`: the first
detail then shows `lastAction: "Back"`, a different `previousRoute` and `settled: false`. What the rule compares is markup
and control values, so a change that is only painted (a canvas, a style sheet) is not seen.

### Read a per-role verdict

`test-results/bombadil-signed-in/verdict.json` (artifact `bombadil-signed-in-<ROLE>`):

- `FAIL`: a property was violated. `violations` lists `entry: property`. Reproduce it before calling it a defect, as above.
- `CANNOT_RUN`: nothing counts. Causes include: the entry started on the Clerk sign-in page (`not authenticated`), a
  required screen was never reached (`required screen never reached: ...`), a denied-route probe never stayed on its
  route, a probe that never showed the denial heading, **a deal-capable role that did not see each seeded deal loaded on
  its own page**, a role that must see a net profit figure and did not on both deals, a missing or foreign deals file, a
  timeout, too few states, Bombadil exit 1, an unhealthy app, a seat that does not hold the role, a session that is
  another Clerk user, an entry with no settled state. A probe counts only the denied screen itself, not a sub-page of it.
  A missing net profit figure says how many loaded deal states were ready and how many were still loading, to tell "too
  slow" from "not shown".
- `PASS`: every entry exited 0 with enough states, the role reached its required screens, every denied probe showed its
  denial heading, a deal-capable role saw both seeded deals loaded (OWNER, ACCOUNTANT and SENIOR_ACCOUNTANT with a net
  profit figure on each), and nothing was violated. `dealWorkspaceStates` (deal URLs) is reported only; the verdict uses
  `dealLoadedStates`, `netProfitFigureStates` and, per deal entry, `ownLoadedStates` and `ownNetProfitStates`.
  A seeded deal page does not count towards the required screens, because the runner opened it.
  Required screens, probes and denial headings count only from settled states (`settledStates`, `settledPaths`).
- `notExercised`: the properties this role's run could not evaluate by design, also appended to a PASS reason, so a PASS
  does not cover them. OWNER has no denied route (`roleRespectsRouteGuards`); RECEPTION opens no deal (the money rules);
  a role that holds every deal money permission has nothing forbidden to it; a role that may see the net profit figure
  cannot break `netProfitFigureOnlyForPermittedRoles`; and the `view:commissions` rule currently has nothing to look at
  for any role. Each screen the role may not open whose denial no state showed is listed by name (a denial on a
  sub-page does not count for its parent), and so is each group of controls refused on purpose, for the roles that can
  reach it. It changes no verdict.
- A violation from an entry that started signed out is discounted. One from any other entry keeps the verdict `FAIL`,
  with the signed-out entries named in `problems`.

Required screens, derived from the guard table: OWNER deals and accounting; MANAGER deals only (it holds no
`view:finance`, so accounting is denied to it and is a probe); SALES sales or deals; RECEPTION leads; ACCOUNTANT and
SENIOR_ACCOUNTANT accounting.

What PASS does not prove: it does not prove any number is right (it never sees the ledger). It does not prove the
deal workspace of a seeded deal looks right in states the run did not visit. All six roles first passed in run
51227415536 (2026-12-23, commit 7908d1f67), with each of the five deal-capable roles on both deals loaded. RECEPTION cannot open deals and gets no deal entry. A guard
that never shows the denial is only caught while the run stays on that screen,
and a probe that never saw the denial heading is CANNOT_RUN. Phone viewport and Arabic exploration are out of scope (the language toggle can still be
clicked at random). The run is not reproducible from a seed.

## Limits and next slices

One viewport (1024x768); no backend oracle.

1. A deal page versus Sales & Profit report money check through a custom action.
2. PR-time execution inside the trusted swarm.
3. Phone viewport and Arabic exploration.

## Sources

- Manual: https://antithesishq.github.io/bombadil/ (browser testing, specification language, default properties and
  actions, CLI). Types read from `node_modules/@antithesishq/bombadil/dist`; the `--help` output of 0.8.0 is the
  authority where the manual differs.
- Chrome lookup (`google-chrome`, `google-chrome-stable`, `chromium`, `chromium-browser`, `chrome` on `PATH`) was read
  from strings in the 0.8.0 Linux binary, not from the manual.
- Route list copied from `proxy.ts` into `scripts/bombadil/publicRoutes.ts`; `scripts/bombadil/publicRoutes.test.ts` fails when they drift. The spec rules (auth links, broken text, direction, deal money ids) live in `scripts/bombadil/surfaceRules.ts` so the unit suite and Sonar coverage measure them; `bombadil/` itself cannot be measured because `scripts/validateLcovSources.cjs` admits no source outside convex/, scripts/, quality/guardrails/, apps/mobile and packages/shared.
