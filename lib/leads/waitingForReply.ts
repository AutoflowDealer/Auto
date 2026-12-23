/**
 * Which of a customer's messages still wait for a person to answer.
 *
 * An automatic reply is not an answer. A direct-message reply is stored only on
 * the newest message at the moment of sending (convex/utils/socialDmAccess.ts),
 * and the chat is read as a whole, so it answers that message and everything
 * before it in the same sender's chat. A message that arrived during the send is
 * newer than the one carrying the reply, so it still waits. A comment reply
 * answers that one comment.
 *
 * Pass messages without text too: a reply can sit on one. They never wait.
 */
type InboundMessage = {
  platform: "instagram" | "facebook";
  kind: "comment" | "dm";
  _creationTime: number;
  senderInstagramId?: string;
  senderFacebookId?: string;
  text?: string;
  manualRepliedAt?: number;
};

const chatOf = (message: InboundMessage) =>
  `${message.platform}:${message.senderInstagramId ?? message.senderFacebookId}`;

export function unansweredMessages<T extends InboundMessage>(messages: T[]): T[] {
  // Per chat, the newest message that carries a reply.
  const answeredUpTo = new Map<string, number>();
  for (const message of messages) {
    if (message.kind !== "dm" || !message.manualRepliedAt) continue;
    const chat = chatOf(message);
    answeredUpTo.set(chat, Math.max(message._creationTime, answeredUpTo.get(chat) ?? 0));
  }

  return messages.filter(
    (message) =>
      Boolean(message.text?.trim()) &&
      !message.manualRepliedAt &&
      !(message.kind === "dm" && message._creationTime <= (answeredUpTo.get(chatOf(message)) ?? 0))
  );
}
