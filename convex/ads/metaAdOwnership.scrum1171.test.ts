import { describe, expect, test } from "vitest";
import { classifyAd, parseCreativeSignals, type AdOwnership, type ConfirmedIdentity } from "./metaAdOwnership";

// SCRUM-1171 S3a: which ads of a shared account are the dealership's
// (docs/adr/2026-12-25-scrum1171-s3-ad-ownership.md). Every id here is invented.

const OUR_PAGE = "111000111";
const OUR_IG = "222000222";
const THEIR_PAGE = "333000333";
const THEIR_IG = "444000444";

const PAGE_ONLY: ConfirmedIdentity = { pageId: OUR_PAGE };
const BOTH: ConfirmedIdentity = { pageId: OUR_PAGE, instagramId: OUR_IG };

const story = (page: string) => `${page}_5550001`;
const classify = (creative: unknown, identity: ConfirmedIdentity) => classifyAd(parseCreativeSignals(creative), identity);

type Row = [string, unknown, ConfirmedIdentity, AdOwnership];

const RULE_1_UNREADABLE: Row[] = [
  ["no creative at all", undefined, BOTH, "unknown"],
  ["a null creative", null, BOTH, "unknown"],
  ["a creative that is text", "creative", BOTH, "unknown"],
  ["a creative that is a list", [], BOTH, "unknown"],
  ["a field-level error", { actor_id: OUR_PAGE, error: { code: 100 } }, BOTH, "unknown"],
  ["an empty actor id", { actor_id: "", effective_object_story_id: story(OUR_PAGE) }, BOTH, "unknown"],
  ["a null actor id", { actor_id: null, instagram_user_id: OUR_IG }, BOTH, "unknown"],
  ["a numeric actor id", { actor_id: 111000111 }, BOTH, "unknown"],
  ["a non-digit actor id", { actor_id: "page-one" }, BOTH, "unknown"],
  ["a padded actor id", { actor_id: ` ${OUR_PAGE}` }, BOTH, "unknown"],
  ["an error object in place of an id", { actor_id: { error: "nope" } }, BOTH, "unknown"],
  ["a story id without a post part", { actor_id: OUR_PAGE, effective_object_story_id: OUR_PAGE }, BOTH, "unknown"],
  ["a story id with an empty page part", { actor_id: OUR_PAGE, effective_object_story_id: "_5550001" }, BOTH, "unknown"],
  ["a story id with a text post part", { effective_object_story_id: `${OUR_PAGE}_abc` }, BOTH, "unknown"],
  ["an empty Instagram id", { actor_id: OUR_PAGE, instagram_user_id: "" }, BOTH, "unknown"],
  ["a sponsor object without its id", { actor_id: OUR_PAGE, facebook_branded_content: {} }, BOTH, "unknown"],
  ["a sponsor object that is text", { actor_id: OUR_PAGE, facebook_branded_content: "x" }, BOTH, "unknown"],
  ["a malformed sponsor page id", { actor_id: OUR_PAGE, branded_content_sponsor_page_id: "" }, BOTH, "unknown"],
];

const RULE_2_PARTNER: Row[] = [
  ["a foreign sponsor page", { actor_id: OUR_PAGE, facebook_branded_content: { sponsor_page_id: THEIR_PAGE } }, BOTH, "unknown"],
  ["a foreign legacy sponsor page", { actor_id: OUR_PAGE, branded_content_sponsor_page_id: THEIR_PAGE }, BOTH, "unknown"],
  ["an unexplained partner block", { actor_id: OUR_PAGE, branded_content: { instagram_partner: true } }, BOTH, "unknown"],
  ["an empty partner block", { actor_id: OUR_PAGE, branded_content: {} }, BOTH, "unknown"],
  ["a foreign Page with a foreign sponsor", { actor_id: THEIR_PAGE, branded_content_sponsor_page_id: THEIR_PAGE }, BOTH, "unknown"],
];

const RULE_3_CONFLICT: Row[] = [
  ["actor ours, story theirs", { actor_id: OUR_PAGE, effective_object_story_id: story(THEIR_PAGE) }, BOTH, "unknown"],
  ["actor theirs, story ours", { actor_id: THEIR_PAGE, effective_object_story_id: story(OUR_PAGE) }, BOTH, "unknown"],
  ["Page ours, confirmed Instagram not ours", { actor_id: OUR_PAGE, instagram_user_id: THEIR_IG }, BOTH, "unknown"],
  ["Page theirs, Instagram ours", { actor_id: THEIR_PAGE, instagram_user_id: OUR_IG }, BOTH, "unknown"],
  ["we sponsor another Page's ad", { actor_id: THEIR_PAGE, facebook_branded_content: { sponsor_page_id: OUR_PAGE } }, BOTH, "unknown"],
];

const RULE_4_OURS: Row[] = [
  ["actor only", { actor_id: OUR_PAGE }, PAGE_ONLY, "ours"],
  ["story only", { effective_object_story_id: story(OUR_PAGE) }, PAGE_ONLY, "ours"],
  ["actor and story", { actor_id: OUR_PAGE, effective_object_story_id: story(OUR_PAGE) }, BOTH, "ours"],
  ["confirmed Instagram only", { instagram_user_id: OUR_IG }, BOTH, "ours"],
  ["our Page with an Instagram id nobody confirmed", { actor_id: OUR_PAGE, instagram_user_id: THEIR_IG }, PAGE_ONLY, "ours"],
  ["we are our own sponsor", { actor_id: OUR_PAGE, facebook_branded_content: { sponsor_page_id: OUR_PAGE } }, BOTH, "ours"],
  ["creative id and extra fields are ignored", { id: "9", actor_id: OUR_PAGE, extra: "x" }, BOTH, "ours"],
];

const RULE_5_NOT_OURS: Row[] = [
  ["their actor", { actor_id: THEIR_PAGE }, PAGE_ONLY, "not_ours"],
  ["their story", { effective_object_story_id: story(THEIR_PAGE) }, BOTH, "not_ours"],
  ["their Page and their Instagram", { actor_id: THEIR_PAGE, instagram_user_id: THEIR_IG }, BOTH, "not_ours"],
  ["their Page and an unconfirmed Instagram", { actor_id: THEIR_PAGE, instagram_user_id: OUR_IG }, PAGE_ONLY, "not_ours"],
];

const RULE_6_NOTHING: Row[] = [
  ["no identity field", {}, BOTH, "unknown"],
  ["only post media ids", { effective_instagram_media_id: "555", object_type: "SHARE" }, BOTH, "unknown"],
  ["only an Instagram id that is not ours", { instagram_user_id: THEIR_IG }, BOTH, "unknown"],
  ["only an Instagram id, none confirmed", { instagram_user_id: OUR_IG }, PAGE_ONLY, "unknown"],
  ["only our own sponsorship", { facebook_branded_content: { sponsor_page_id: OUR_PAGE } }, BOTH, "unknown"],
];

describe.each([
  ["rule 1: missing, unreadable or malformed", RULE_1_UNREADABLE],
  ["rule 2: a partner that is not ours", RULE_2_PARTNER],
  ["rule 3: signals disagree", RULE_3_CONFLICT],
  ["rule 4: ours", RULE_4_OURS],
  ["rule 5: not ours", RULE_5_NOT_OURS],
  ["rule 6: everything else", RULE_6_NOTHING],
])("%s", (_name, rows) => {
  test.each(rows)("%s", (_label, creative, identity, expected) => {
    expect(classify(creative, identity)).toBe(expected);
  });
});
