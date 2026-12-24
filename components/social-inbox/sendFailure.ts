import { getErrorMessage, isConvexError } from "@/lib/errors";

/**
 * Why a reply did not go out:
 * - `off`: the platform is not connected to the dealership.
 * - `signin`: the platform's sign-in has expired or was taken away.
 * - `window`: the platform no longer accepts an answer to this message.
 * - `gone`: the message or conversation it answers is not here.
 * - `refused`: the platform said no for another reason.
 * - `unknown`: no answer came back, so it may even have been sent.
 */
export type SendFailureKind = "off" | "signin" | "window" | "gone" | "refused" | "unknown";

/** The box stays closed for these: pressing send again cannot help until something changes. */
export function closesBox(kind: SendFailureKind): kind is "off" | "signin" | "window" {
  return kind === "off" || kind === "signin" || kind === "window";
}

/**
 * The server passes on the platform's own English sentence and no code, so the reason is read
 * from it. A sentence that is not recognised stays `refused`; it is never shown to anyone.
 */
export function sendFailureKind(error: unknown): SendFailureKind {
  // Only a ConvexError is an answer the server chose to give. Anything else is a call that broke.
  if (!isConvexError(error)) return "unknown";
  const said = getErrorMessage(error);
  if (/is not connected for this organization/i.test(said)) return "off";
  if (/^Failed to (reply|send message):/i.test(said)) {
    if (/access token|session has (expired|been invalidated)|OAuthException/i.test(said)) return "signin";
    if (/outside (of )?(the )?allowed window|outside the .*messaging window/i.test(said)) return "window";
    return "refused";
  }
  if (/not found|conversation found for this customer/i.test(said)) return "gone";
  return "unknown";
}
