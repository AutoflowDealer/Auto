import type { cronJobs } from "convex/server";
import { internal } from "../_generated/api";

type CronRegistry = ReturnType<typeof cronJobs>;

export function registerInstagramTokenRefresh(crons: CronRegistry) {
  // Check daily for long-lived tokens expiring within seven days.
  crons.cron("instagram-token-refresh", "0 5 * * *", internal.crons.triggerInstagramTokenRefresh, {});
}

export function registerMetaReplyRetries(crons: CronRegistry) {
  // Retry failed Facebook and Instagram auto-replies before leaving them for manual follow-up.
  crons.interval("social-auto-reply-retries", { minutes: 15 }, internal.crons.triggerSocialAutoReplyRetries, {});
}

export function registerMetaAdsJobs(crons: CronRegistry) {
  crons.cron("meta-ads", "30 3 * * *", internal.ads.metaHealth.checkAll, {});
  crons.interval("meta-ads-spend", { hours: 6 }, internal.ads.metaSpend.syncAll, {});
}
