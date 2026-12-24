import { ConvexError } from "convex/values";
import { expect, test } from "vitest";
import { sendFailureKind } from "./sendFailure";

test.each([
  ["Facebook is not connected for this organization.", "off"],
  ["Failed to send message: Error validating access token: Session has expired on Friday, 05-Dec-26.", "signin"],
  ["Failed to reply: The session has been invalidated because the user changed their password.", "signin"],
  ["Failed to send message: (#10) This message is sent outside of allowed window.", "window"],
  ["Failed to reply: (#100) Object does not exist", "refused"],
  ["Failed to send message: Bad Gateway", "unknown"],
  ["Failed to reply: ", "unknown"],
  ["Failed to reply: An unknown error has occurred.", "unknown"],
  ["Event not found.", "gone"],
  ["No Instagram DM conversation found for this customer.", "gone"],
])("%s is read as %s", (said, kind) => {
  expect(sendFailureKind(new ConvexError(said))).toBe(kind);
});

test("a call that broke without an answer is never read as a refusal", () => {
  expect(sendFailureKind(new Error("Failed to reply: connection lost"))).toBe("unknown");
});
