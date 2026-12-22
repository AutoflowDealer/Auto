/** Which of one customer's social messages still wait for a person to answer. */
type InboundMessage = {
  platform: "instagram" | "facebook";
  kind: "comment" | "dm";
  _creationTime: number;
  text?: string;
  manualRepliedAt?: number;
};

/**
 * An automatic reply is not an answer. A reply is stored on one message only:
 * a direct-message reply answers every message of that chat received before it,
 * while a comment reply answers just that comment.
 */
export function unansweredMessages<T extends InboundMessage>(messages: T[]): T[] {
  const chatRepliedAt = new Map<string, number>();
  for (const { kind, platform, manualRepliedAt } of messages) {
    if (kind !== "dm" || !manualRepliedAt) continue;
    chatRepliedAt.set(platform, Math.max(manualRepliedAt, chatRepliedAt.get(platform) ?? 0));
  }
  return messages.filter(
    (message) =>
      Boolean(message.text?.trim()) &&
      !message.manualRepliedAt &&
      !(message.kind === "dm" && message._creationTime <= (chatRepliedAt.get(message.platform) ?? 0))
  );
}
