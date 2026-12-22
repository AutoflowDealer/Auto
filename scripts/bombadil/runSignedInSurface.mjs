// SCRUM-1177: command line entry of the Bombadil signed-in explorer
// (`pnpm bombadil:signed-in --role <ROLE> --attestation <file>`). Node runs this
// file as the entry point and nothing else imports it, so it runs
// unconditionally (see runPublicSurface.mjs for why there is no main-module test).
// Everything else is in ./signedInRunner.mjs.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSignedIn } from "./signedInRunner.mjs";
import { redactSensitive } from "./signedInVerdict.mjs";

try {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  const { exitCode } = await runSignedIn({
    argv: process.argv.slice(2),
    env: process.env,
    platform: process.platform,
    arch: process.arch,
    root,
  });
  process.exitCode = exitCode;
} catch (error) {
  // A crash is never a pass: no verdict was written, so say so and fail.
  console.error(
    `bombadil verdict: CANNOT_RUN - the signed-in runner crashed: ${redactSensitive(error?.stack ?? error)}`,
  );
  process.exitCode = 1;
}
