import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type SocialEvent = FunctionReturnType<typeof api.socialInbox.listEventsForConversation>[number];
type FacebookMessage = FunctionReturnType<typeof api.facebookEngagement.listFbMessages>[number];

export type Bubble = Readonly<{
  id: string;
  at: number;
  from: "customer" | "us";
  text: string;
  /** Who answered, where the server knows it. */
  by?: string | null;
  automatic?: boolean;
  /** Of a customer's comment: the comment itself, which can be answered. */
  event?: SocialEvent;
  car?: string | null;
}>;

/** One event with the replies it got. */
function withReplies(event: SocialEvent): Bubble[] {
  const bubbles: Bubble[] = [
    { id: event._id, at: event._creationTime, from: "customer", text: event.text ?? "", event, car: event.vehicleSummary },
  ];
  if (event.autoRepliedAt)
    bubbles.push({ id: `${event._id}-auto`, at: event.autoRepliedAt, from: "us", text: event.autoReplyText ?? "", automatic: true });
  if (event.manualRepliedAt)
    bubbles.push({
      id: `${event._id}-reply`, at: event.manualRepliedAt, from: "us", text: event.manualReplyText ?? "", by: event.manualRepliedByName,
    });
  return bubbles;
}

/** Private messages in the order they were written. A comment keeps its answers right under it, as on the post. */
export function bubblesOf(events: readonly SocialEvent[], kind: "comment" | "dm"): Bubble[] {
  const all = events.flatMap(withReplies);
  return kind === "dm" ? all.sort((a, b) => a.at - b.at) : all;
}

export function facebookBubbles(messages: readonly FacebookMessage[]): Bubble[] {
  return messages.map(({ _id, timestamp, direction, text }) => ({
    id: _id, at: timestamp, from: direction === "in" ? "customer" : "us", text: text ?? "",
  }));
}

export type OurReply = Readonly<{ at: number; text: string }>;

/** The reply somebody here gave to a comment. */
export function answerOf(event: SocialEvent | undefined): OurReply | null {
  return event?.manualRepliedAt ? { at: event.manualRepliedAt, text: event.manualReplyText ?? "" } : null;
}

/**
 * The comments that can be answered here. The server keeps one reply for each comment, so a second
 * would take the place of the first in our record. One with something of the reader's in its box stays.
 */
export function answerable(events: readonly SocialEvent[], inUse: (event: SocialEvent) => boolean): SocialEvent[] {
  return events.filter((event) => !event.manualRepliedAt || inUse(event));
}

/**
 * The comment the box answers: the one the reader chose, else one they are already writing an answer
 * to, else the newest without any reply, else the newest that only got an automatic one.
 */
export function commentToAnswer(
  candidates: readonly SocialEvent[],
  chosen: string | null,
  inUse: (event: SocialEvent) => boolean,
): SocialEvent | null {
  const newestFirst = [...candidates].reverse();
  return (
    newestFirst.find(({ _id }) => _id === chosen) ??
    newestFirst.find(inUse) ??
    newestFirst.find(({ autoRepliedAt }) => !autoRepliedAt) ??
    newestFirst[0] ??
    null
  );
}

/** The cars a conversation is about, each once. */
export function carsOf(events: readonly SocialEvent[]): string[] {
  return [...new Set(events.flatMap(({ vehicleSummary }) => (vehicleSummary ? [vehicleSummary] : [])))];
}
