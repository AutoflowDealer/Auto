// SCRUM-1177: prints the Clerk user id of the approver seat (E2E_APPROVER_USER) as
// JSON, so the signed-in explorer can prove the browser session belongs to that
// user and not merely to the same organisation (both seeded seats share one).
// A Clerk user id is an identifier, not a credential. The secret key and the
// email address are read here and never printed.
import { pathToFileURL } from "node:url";
import { resolveClerkUserId } from "../e2ePreviewBootstrap.mjs";
import { clerkFrontendOrigin } from "./signedInSafety.ts";
import { redactSensitive } from "./signedInVerdict.mjs";

/** The JSON text for the approver seat, or throws a message that names no secret. */
export async function approverSeatClerkIdJson(env, resolve = resolveClerkUserId) {
  const email = env.E2E_APPROVER_USER;
  if (!email) throw new Error("E2E_APPROVER_USER is not set");
  const approverClerkUserId = await resolve({
    email,
    secretKey: env.CLERK_SECRET_KEY,
  });
  // The Clerk frontend host (from the public publishable key) is the one other
  // origin the explorer may visit: the development handshake.
  const clerkOrigin = clerkFrontendOrigin(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
  return JSON.stringify({ approverClerkUserId, clerkOrigin });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(`${await approverSeatClerkIdJson(process.env)}\n`);
  } catch (error) {
    // The job log is public: a lookup error names the seat's (masked) email.
    console.error(redactSensitive(error instanceof Error ? error.message : String(error)));
    process.exit(1);
  }
}
