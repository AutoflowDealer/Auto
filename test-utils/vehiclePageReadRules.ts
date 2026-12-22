/**
 * The server's refusal rules for the role- or plan-limited reads behind the vehicles
 * page. `convex/vehiclePageRoleReads.test.ts` checks this table against the real
 * functions, and the component tests use it as their mocked server, so a screen test
 * cannot invent a refusal (or a success) the backend would not give.
 */
export type ReadRule = Readonly<{ permission: string; needsSocialInbox: boolean }>;

export const VEHICLE_PAGE_READ_RULES: Readonly<Record<string, ReadRule>> = {
  "socialIntegrations:getConnectionStatus": { permission: "view:settings", needsSocialInbox: true },
  "facebookIntegrations:getConnectionStatus": { permission: "view:settings", needsSocialInbox: true },
  "socialPostingData:listForVehicle": { permission: "view:vehicle_info", needsSocialInbox: true },
  "vehicles:listAcquisitionBankOptions:CREATE": { permission: "create:vehicles", needsSocialInbox: false },
  "vehicles:listAcquisitionBankOptions:EDIT": { permission: "edit:vehicles", needsSocialInbox: false },
};

/** The server's refusal message for this read, or null when the server allows it. */
export function readRefusal(
  key: string,
  permissions: readonly string[],
  hasSocialInbox: boolean,
): string | null {
  const rule = VEHICLE_PAGE_READ_RULES[key];
  if (!rule) return null;
  if (!permissions.includes(rule.permission)) {
    return `Forbidden: Missing required permissions: ${rule.permission}`;
  }
  if (rule.needsSocialInbox && !hasSocialInbox) {
    return "Upgrade required: your current plan does not include Social Inbox.";
  }
  return null;
}
