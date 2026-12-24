/** Where this post or chat is on Facebook or Instagram, or null when it cannot be linked to. */
export function buildPostUrl(
  platform: "instagram" | "facebook",
  kind: "comment" | "dm",
  postId: string | undefined | null,
  senderHandle: string | undefined | null,
): string | null {
  if (kind === "dm") {
    return platform === "facebook" ? "https://www.facebook.com/messages/" : "https://www.instagram.com/direct/inbox/";
  }
  if (platform === "facebook" && postId) return `https://www.facebook.com/${postId}`;
  if (platform === "instagram" && senderHandle) return `https://www.instagram.com/${senderHandle}/`;
  return null;
}
