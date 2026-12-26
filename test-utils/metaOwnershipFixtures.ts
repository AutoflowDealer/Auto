import { api } from "../convex/_generated/api";
import {
  SYNTHETIC_TOKEN,
  acct,
  granted,
  mockGraph,
  setupAdsOrgs,
  type AdsOrgs,
  type GraphCall,
  type GraphReply,
  type ModuleMap,
} from "./metaAdsFixtures";

/** Scaffolding for the SCRUM-1171 S3a ownership check. Every id and name is invented. */

export const OUR_PAGE = "111000111";
export const OUR_IG = "222000222";
export const THEIR_PAGE = "333000333";

/** Text Meta might send that must never reach a row, a log, an audit entry or a result. */
export const CANARY = {
  name: "CANARY-AD-NAME",
  body: "CANARY-AD-TEXT",
  page: "999000999999",
  theirAdId: "888000888888",
};

export interface FakeAd {
  id: string;
  effective_status: string;
  creative?: unknown;
  [extra: string]: unknown;
}

export function ad(id: string, creative: unknown, effective_status = "ACTIVE"): FakeAd {
  return { id, effective_status, creative, name: CANARY.name, body: CANARY.body, spend: "12.345" };
}

export const ours = (id: string, status?: string) =>
  ad(id, { actor_id: OUR_PAGE, effective_object_story_id: `${OUR_PAGE}_71`, title: CANARY.body }, status);

export const theirs = (id: string, status?: string) =>
  ad(id, { actor_id: CANARY.page, effective_object_story_id: `${CANARY.page}_72`, body: CANARY.body }, status);

/** Five of ours and five of somebody else's (paused and archived among them), one partner ad, one with no signal. */
export const MIXED_ADS: FakeAd[] = [
  ours("9001"),
  ours("9002", "PAUSED"),
  ours("9003", "ARCHIVED"),
  ours("9004", "CAMPAIGN_PAUSED"),
  ours("9005"),
  theirs(CANARY.theirAdId),
  theirs("9102", "PAUSED"),
  theirs("9103", "ARCHIVED"),
  theirs("9104"),
  theirs("9105"),
  ad("9201", { actor_id: OUR_PAGE, facebook_branded_content: { sponsor_page_id: THEIR_PAGE } }),
  ad("9202", { object_type: "SHARE" }),
];

/** Answers the connect calls, and serves `/act_<id>/ads` from `lists`, filtered by the requested statuses as Meta does. */
export function adsGraph(lists: Record<string, FakeAd[]>, onAds?: (call: GraphCall) => GraphReply | undefined | Promise<GraphReply | undefined>) {
  return mockGraph(async (call) => {
    const { pathname, searchParams } = call.url;
    if (pathname.endsWith("/me/permissions")) return { body: granted("ads_read", "public_profile") };
    if (pathname.endsWith("/me/adaccounts")) return { body: { data: Object.keys(lists).map((id) => acct(id)) } };
    const override = await onAds?.(call);
    if (override) return override;
    const accountId = /\/act_(\d+)\/ads$/.exec(pathname)?.[1] ?? "";
    const wanted = JSON.parse(searchParams.get("effective_status") ?? "[]") as string[];
    return { body: { data: (lists[accountId] ?? []).filter((row) => wanted.includes(row.effective_status)) } };
  });
}

/** Connects the first org with the given accounts, all selected. */
export async function connectedAdsOrg(modules: ModuleMap, accountIds: string[] = ["1001"], pilot: "both" | "first" = "both"): Promise<AdsOrgs> {
  const s = await setupAdsOrgs(modules, pilot);
  adsGraph(Object.fromEntries(accountIds.map((id) => [id, []])));
  const { generation } = await s.owner.action(api.ads.metaConnection.connect, { orgId: s.orgId, token: SYNTHETIC_TOKEN });
  await s.owner.mutation(api.ads.metaConnection.selectAccounts, { orgId: s.orgId, generation, accountIds });
  return s;
}
