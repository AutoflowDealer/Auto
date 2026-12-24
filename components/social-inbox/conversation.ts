import type { Id } from "@/convex/_generated/dataModel";

export type Platform = "instagram" | "facebook";
export const PLATFORMS = ["instagram", "facebook"] as const satisfies readonly Platform[];

/** One conversation: a person's private messages on a platform, or their comments under one post. */
export type Conversation = {
  customerId: Id<"customers">;
  platform: Platform;
  kind: "comment" | "dm";
  /** Of comments only. */
  postId: string | null;
};

/** The same for the same conversation, wherever it was read from. */
export function conversationId({ customerId, platform, kind, postId }: Conversation): string {
  return [customerId, platform, kind, postId ?? ""].join(":");
}

/** The page's address with this conversation open, so a reload and the back button keep the place. */
export function conversationHref(orgId: string, { customerId, platform, kind, postId }: Conversation): string {
  const query = new URLSearchParams({ with: customerId, on: platform, kind });
  if (postId) query.set("post", postId);
  return `/${orgId}/social-inbox?${query}`;
}

/** The conversation the address names, or null when it names none. */
export function conversationIn(query: Pick<URLSearchParams, "get"> | null): Conversation | null {
  const customerId = query?.get("with");
  const on = query?.get("on");
  const kind = query?.get("kind");
  const platform = PLATFORMS.find((one) => one === on);
  if (!customerId || !platform || (kind !== "comment" && kind !== "dm")) return null;
  return {
    customerId: customerId as Id<"customers">,
    platform,
    kind,
    postId: kind === "comment" ? (query?.get("post") ?? null) : null,
  };
}

export const instagramProfile = (handle: string) => `https://www.instagram.com/${encodeURIComponent(handle)}/`;

/** Where the conversation is on the platform itself, or null when there is no such address. */
export function outsideUrl({ platform, kind, postId }: Conversation, handle: string | null | undefined): string | null {
  if (platform === "facebook") {
    if (kind === "dm") return "https://www.facebook.com/messages/";
    return postId ? `https://www.facebook.com/${encodeURIComponent(postId)}` : null;
  }
  if (!handle) return kind === "dm" ? "https://www.instagram.com/direct/inbox/" : null;
  return kind === "dm" ? `https://ig.me/m/${encodeURIComponent(handle)}` : instagramProfile(handle);
}
