// SCRUM-1177: command line entry of the signed-in browser host. The runner
// (signedInRunner.mjs) starts it as a child and stops it with SIGTERM. Node runs
// this file as the entry point and nothing imports it, so it runs
// unconditionally (see runPublicSurface.mjs for why there is no main-module test).
import { launchSignedInBrowser, realLauncherDeps } from "./signedInBrowser.mjs";
import { redactSensitive } from "./signedInVerdict.mjs";

try {
  await launchSignedInBrowser(
    { argv: process.argv.slice(2), env: process.env },
    realLauncherDeps,
  );
  process.exitCode = 0;
} catch (error) {
  // The message names no credential: the storage state is never printed.
  console.error(
    `signed-in browser failed: ${redactSensitive(error?.message ?? error)}`,
  );
  process.exitCode = 1;
}
