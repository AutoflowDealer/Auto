/**
 * The unit coverage report's files, imported by vitest.config.ts and by the coverage runner (SCRUM-1151).
 * Track files that have dedicated unit/integration test suites. Convex mutations with minimal tests
 * and all UI components/pages are covered by the Playwright E2E suite instead.
 */
export const COVERAGE_INCLUDE = [
  "lib/colorUtils.ts",
  "lib/commission.ts",
  "lib/vinHelpers.ts",
  "lib/financing.ts",
  "lib/messageStamp.ts",
  "convex/orgSettings.ts",
  "convex/orgLeadSources.ts",
  "convex/orgPipelineStages.ts",
  "convex/orgCustomFields.ts",
  "convex/orgValuationCompanies.ts",
  "convex/wizardDrafts.ts",
  "convex/utils/tenancy.ts",
  "convex/notifications.ts",
  "convex/notificationPreferences.ts",
  "convex/utils/notifications.ts",
  "lib/notifications/types.ts",
  "lib/notifications/render.ts",
];
