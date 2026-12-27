/**
 * The server's refusal rules for the role- or plan-limited reads behind the vehicles
 * page. `convex/vehiclePageRoleReads.test.ts` checks this table against the real
 * functions, and the component tests use it as their mocked server, so a screen test
 * cannot invent a refusal (or a success) the backend would not give.
 */
/** `permission: null` means any member of the organisation may read it. */
export type ReadRule = Readonly<{ permission: string | null; needsSocialInbox: boolean }>;

export const VEHICLE_PAGE_READ_RULES: Readonly<Record<string, ReadRule>> = {
  "subscriptions:getMySubscription": { permission: null, needsSocialInbox: false },
  "socialIntegrations:getConnectionStatus": { permission: "view:settings", needsSocialInbox: true },
  "facebookIntegrations:getConnectionStatus": { permission: "view:settings", needsSocialInbox: true },
  "socialPostingData:listForVehicle": { permission: "view:vehicle_info", needsSocialInbox: true },
  "vehicles:listAcquisitionBankOptions:CREATE": { permission: "create:vehicles", needsSocialInbox: false },
  "vehicles:listAcquisitionBankOptions:EDIT": { permission: "edit:vehicles", needsSocialInbox: false },
  "customers:list": { permission: "view:customers", needsSocialInbox: false },
  "memberships:list": { permission: "view:users", needsSocialInbox: false },
  // Writes behind the test drive controls, so the screen offers only what the server accepts.
  "test_drives:create": { permission: "manage:test_drives", needsSocialInbox: false },
  "test_drives:complete": { permission: "manage:test_drives", needsSocialInbox: false },
};

/** The server's refusal message for this read, or null when the server allows it. */
export function readRefusal(
  key: string,
  permissions: readonly string[],
  hasSocialInbox: boolean,
): string | null {
  const rule = VEHICLE_PAGE_READ_RULES[key];
  if (!rule) return null;
  if (rule.permission && !permissions.includes(rule.permission)) {
    return `Forbidden: Missing required permissions: ${rule.permission}`;
  }
  if (rule.needsSocialInbox && !hasSocialInbox) {
    return "Upgrade required: your current plan does not include Social Inbox.";
  }
  return null;
}
