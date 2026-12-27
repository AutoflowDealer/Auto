/**
 * SCRUM-1171 S3a: which ads of a shared Meta ad account are the dealership's
 * (docs/adr/2026-12-25-scrum1171-s3-ad-ownership.md). Pure: no I/O.
 *
 * Fields: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative
 * A missing field is never read as "not ours"; a field that cannot be read makes the ad `unknown`.
 */

/** The Page and Instagram account the owner confirmed as the dealership's. */
export interface ConfirmedIdentity {
  pageId: string;
  instagramId?: string;
}

/** The identity fields of one creative. No name, text, picture or spend is carried. */
export interface CreativeSignals {
  pageIds: string[];
  instagramId: string | null;
  sponsorPageIds: string[];
  /** A partner block with nothing AutoFlow understands in it. */
  unreadPartner: boolean;
}

export type AdOwnership = "ours" | "not_ours" | "unknown";

/** If Meta lists one ad with conflicting identities, exclude it from owned results. */
export function classifyById(
  ads: readonly { adId: string; signals: CreativeSignals | null }[],
  identity: ConfirmedIdentity
): Map<string, AdOwnership> {
  const byId = new Map<string, AdOwnership>();
  for (const { adId, signals } of ads) {
    const next = classifyAd(signals, identity);
    const seen = byId.get(adId);
    byId.set(adId, seen === undefined || seen === next ? next : "unknown");
  }
  return byId;
}

const DIGITS = /^[0-9]{1,32}$/;
// `effective_object_story_id` is `<owner>_<post>`.
const STORY_ID = /^([0-9]{1,32})_[0-9]{1,32}$/;

class Unreadable extends Error {}

function refuse(): never {
  throw new Unreadable();
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return refuse();
  const object = value as Record<string, unknown>;
  return object.error === undefined ? object : refuse();
}

/** `null` when the field is absent; an empty, padded or non-digit value is unreadable, not absent. */
function optionalId(value: unknown): string | null {
  if (value === undefined) return null;
  return typeof value === "string" && DIGITS.test(value) ? value : refuse();
}

function storyPageId(value: unknown): string | null {
  if (value === undefined) return null;
  const match = typeof value === "string" ? STORY_ID.exec(value) : null;
  return match ? match[1] : refuse();
}

/** The sponsor Page of `facebook_branded_content`; a block without it is unreadable. */
function blockSponsorPageId(block: unknown): string | null {
  if (block === undefined) return null;
  return optionalId(asObject(block).sponsor_page_id) ?? refuse();
}

const present = (ids: (string | null)[]): string[] => ids.filter((id): id is string => id !== null);

/** `null` when the creative is missing, unreadable or malformed. */
export function parseCreativeSignals(creative: unknown): CreativeSignals | null {
  try {
    const raw = asObject(creative);
    const partner = raw.branded_content;
    if (partner !== undefined) asObject(partner);
    return {
      pageIds: present([optionalId(raw.actor_id), storyPageId(raw.effective_object_story_id)]),
      instagramId: optionalId(raw.instagram_user_id),
      sponsorPageIds: present([
        optionalId(raw.branded_content_sponsor_page_id),
        blockSponsorPageId(raw.facebook_branded_content),
      ]),
      unreadPartner: partner !== undefined,
    };
  } catch (error) {
    if (error instanceof Unreadable) return null;
    throw error;
  }
}

/** The first matching rule wins; the numbers are the ADR's. */
export function classifyAd(signals: CreativeSignals | null, identity: ConfirmedIdentity): AdOwnership {
  // 1. Nothing readable.
  if (signals === null) return "unknown";
  const { pageId, instagramId } = identity;
  // 2. A partner or sponsor that is not ours.
  if (signals.unreadPartner || signals.sponsorPageIds.some((id) => id !== pageId)) return "unknown";
  // An Instagram id says nothing until the owner has confirmed one.
  const comparableInstagram = instagramId === undefined ? null : signals.instagramId;
  const ourPage = signals.pageIds.includes(pageId);
  const theirPage = signals.pageIds.some((id) => id !== pageId);
  const ourInstagram = comparableInstagram !== null && comparableInstagram === instagramId;
  // 3. One signal is ours and another is not. Our own sponsorship counts as ours here.
  const anyOurs = ourPage || ourInstagram || signals.sponsorPageIds.length > 0;
  const anyTheirs = theirPage || (comparableInstagram !== null && !ourInstagram);
  if (anyOurs && anyTheirs) return "unknown";
  // 4. A Page or the confirmed Instagram account is ours.
  if (ourPage || ourInstagram) return "ours";
  // 5. A Page is named and it is not ours.
  if (theirPage) return "not_ours";
  // 6. Anything else.
  return "unknown";
}
