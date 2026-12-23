// Every way a support session can have ended, read and write, against the same session still open.
const missing = [["live-query", "missing-query"], ["live-mutation", "missing-mutation"]] as const;
const revoked = [["live-query", "revoked-query"], ["live-mutation", "revoked-mutation"]] as const;
const expired = [
  ["live-query", "expired-query"],
  ["live-query", "boundary-query"],
  ["live-mutation", "expired-mutation"],
  ["live-mutation", "boundary-mutation"],
] as const;
const ended = [...missing, ...revoked, ...expired] as const;

export const impersonationPairs = [
  ["enforceImpersonationGrant/if:! grantId", [["ordinary", "live-mutation"]]],
  ["enforceImpersonationGrant/negation:! grantId", [["ordinary", "live-mutation"]]],
  ["enforceImpersonationGrant/if:! ( await isGrantOpen ( ctx , grantId ) )", ended],
  ["enforceImpersonationGrant/negation:! ( await isGrantOpen ( ctx , grantId ) )", ended],
  ["enforceImpersonationGrant/if:! isMutationCtx ( ctx )", [["live-query", "live-mutation"]]],
  ["enforceImpersonationGrant/negation:! isMutationCtx ( ctx )", [["live-query", "live-mutation"]]],
  ["enforceImpersonationGrant/ternary:args . requiredPermissions . length > 0", [["live-mutation", "empty-audit-label"]]],
  ["enforceImpersonationGrant/comparison:args . requiredPermissions . length > 0", [["live-mutation", "empty-audit-label"]]],
  ["isGrantOpen/logical:! ! grant && ! grant . revokedAt && grant . expiresAt > Date . now ( )", ended],
  ["isGrantOpen/logical:! ! grant && ! grant . revokedAt", [...missing, ...revoked]],
  // The inner and the outer "&&" each list these two operands.
  ["isGrantOpen/atom:! ! grant", missing],
  ["isGrantOpen/atom:! ! grant", missing],
  ["isGrantOpen/atom:! grant . revokedAt", revoked],
  ["isGrantOpen/atom:! grant . revokedAt", revoked],
  ["isGrantOpen/atom:grant . expiresAt > Date . now ( )", expired],
  ["isGrantOpen/negation:! ! grant", missing],
  ["isGrantOpen/negation:! grant", missing],
  ["isGrantOpen/negation:! grant . revokedAt", revoked],
  ["isGrantOpen/comparison:grant . expiresAt > Date . now ( )", expired],
] as const;
