# The Meta ads connection is an owner-pasted, read-only system-user token, sealed server-side and fenced by generation

Status: Accepted. [SCRUM-1171](https://autoflowdealer.atlassian.net/browse/SCRUM-1171) slice S2 (backend only). Owner chose this path (option A) on 2026-12-21 after the design review of the OAuth version (Jira c27169, c27171).

AutoFlow reads a dealer's Meta ad accounts with one token. The owner creates a system user in the dealer's own Meta business portfolio, assigns it the ad accounts with `ads_read`, and pastes a non-expiring token once. There is no OAuth redirect, callback, app id or app secret in this repository.

## Decision

**Token path.** The token arrives in one owner-only action, `ads/metaConnection:connect({ orgId, token })`. The action:
1. admits the owner and the pilot org (internal query);
2. shape-checks the token;
3. checks the key is configured;
4. reads `/me/permissions` and `/me/adaccounts`;
5. seals the token;
6. calls an internal mutation that stores only ciphertext, iv, key version and the discovered account ids, names and currencies.

No mutation argument, row, log line, error or public response carries the plaintext.

**Invariants.**
- **I1 Tenancy.** Every public entry calls `requireOwner` (the status query allows holders of `view:ads_performance` too). Rows are read through the `by_org` indexes only.
- **I2 No plaintext.**
  - `connect` declares `args: v.any()` for the whole request, not an object of `v.any()` fields. An object validator still rejects a missing or extra field, and that platform error prints the whole argument object, token included. The request is parsed by hand: a plain object with exactly `orgId` and `token` (the `keyStore.ts` `parseSealRequest` precedent).
  - Caught errors are logged by class name only, because a validator error message can carry its argument object.
  - Graph calls send `Authorization: Bearer` ([RFC 6750](https://www.rfc-editor.org/rfc/rfc6750.html) section 2.1), never a query parameter, and `paging.next` URLs are accepted only on the fixed Graph origin with `access_token` stripped.
  - Every error is a fixed string.
  - The status query returns an explicit allowlist.
- **I3 Read-only.**
  - `/me/permissions` must grant `ads_read` and nothing outside `ads_read`, `public_profile`. A token with `ads_management`, `business_management` (it can write to the Business Manager API) or any other permission is refused.
  - The permission list is read to its last page. An incomplete, broken or malformed list refuses the token, so a write permission on a later page cannot be missed.
  - A permission status outside Meta's documented `granted`, `declined` and `expired` is malformed, because it cannot be read as "not granted" ([Meta permissions edge](https://developers.facebook.com/docs/graph-api/reference/user/permissions/)).
  - A `paging.next` URL counts only when it stays on the list being read: same origin, and a path that ends in the same edge. Another edge of the same origin is malformed.
  - Only GET exists in the client.
- **I4 Encryption.**
  - New module `convex/ads/metaAdsCrypto.ts`: AES-256-GCM, a fresh 96-bit IV per seal ([NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final)), master key `META_ADS_ENCRYPTION_KEY` (base64, 32 bytes), AAD `meta-ads:v1:<orgId>`.
  - `domains/ai/keyCrypto.ts` is untouched. Its AAD is the bare provider name, so an `ai:` prefix would have broken stored AI keys (design attack A5). A fixed-fixture test, produced by the unmodified code, pins this.
  - A separate key keeps AI and ads rotation and incident response independent.
- **Availability (SCRUM-1291).** After tenant authorization and `view:ads_performance`, `getAvailability` returns only whether the current dealership is in the pilot. A negative answer lets the two Ads pages explain why connection is unavailable without reading accounts. It grants no access. Account reads and all writes still check the pilot independently. See [Convex authentication in functions](https://docs.convex.dev/auth/functions-auth) and the owner and pilot tests in `metaConnection.scrum1171.test.ts`.
- **I5 Pilot gate.** `META_ADS_PILOT_ORG_IDS` (comma-separated org ids) is checked on every entry with one fixed refusal. Unset admits nobody. The health cron skips non-pilot orgs.
- **I6 Generation fence.**
  - The `metaAdConnections` row carries `generation`. `connect` writes generation+1. `disconnect` clears the ciphertext, sets `disconnected` and bumps it. With no row yet, `disconnect` inserts a `disconnected` row at generation 1, so a first connect still in flight is refused as stale.
  - A connect, a health result or a selection carries the generation it started from. The writing mutation drops it if the generation moved.
  - A request already admitted can finish its Graph call; its result is discarded. This is the admitted-request boundary the design attack A4 asked to be explicit (Convex actions cannot be cancelled mid-flight: <https://docs.convex.dev/functions/actions>).
- **I7 Honest health.**
  - Connection status is `healthy`, `lost`, `failed` or `disconnected`, with a fixed `reasonCode` and `lastCheckedAt`.
  - `lost` is only Graph error code 190, or code 102 with a session subcode (458, 459, 460, 463, 467). See [Meta error handling](https://developers.facebook.com/docs/graph-api/guides/error-handling/).
  - Throttling (HTTP 429, codes 4, 17, 32, 613, 80000, 80003, 80004), 5xx, transport errors, malformed bodies, an incomplete enumeration and any local decrypt or config failure are `failed`, never `lost`.
  - Per-account presence is judged only on a complete enumeration of `/me/adaccounts` (cursor paging, bounded at 10 pages of 100; [Meta paging](https://developers.facebook.com/docs/graph-api/results/)). An incomplete read leaves accounts unchanged.
  - Meta's `account_status` is stored apart from our status.
  - A failure never touches campaigns, insights or the two sync clocks.
  - The mutation that writes a health result re-checks the pilot list and that the org exists and is not suspended, because the check at the start of the action may be stale.
  - A complete enumeration also replaces `pendingAccounts`, so the picker never offers an account the token can no longer read. A `paging` value that is present but not an object is malformed, not the last page.

**Accounts.** `connect` stores discovered accounts as `pendingAccounts` on the connection row (bounded by the 1,000-account page cap; no secret, no money). `selectAccounts` requires every chosen id to be in the pending list of the current generation, or it writes nothing. The connection must be `healthy`: on `lost` the owner reconnects, on `failed` the owner reconnects or waits for the next good check. It upserts by `by_org_metaAccount` so row ids, and with them history, stay valid. Accounts left out become `lost` with reason `deselected`. A zero selection is refused (use `disconnect`). A selection that would leave the org with more than 2,000 account rows, history included, is refused with its own fixed text and writes nothing. `selectAccounts` is the only code that inserts these rows, so every other read of the org's accounts is complete.

**Health cron.** A daily cron calls `checkAll`, which looks up the connection of each org on the pilot list through `by_org`, so rows of other or disconnected orgs cannot push a live one out of the run. It only lists live connections and schedules one `healthCheckOrg` per org, so one org's failure or timeout cannot stop the others ([Convex scheduled functions](https://docs.convex.dev/scheduling/scheduled-functions)). The check decrypts in memory and writes through the generation-checked mutation.

**Audit.** Connect, reconnect, select and disconnect each write one `adminAuditLog` row in the same transaction, with the actor, the org, the status, the generation and the account ids or count. For connect, reconnect and disconnect the count is the number of accounts the stored token could read. The row never holds the token, the ciphertext, the iv or any part of them.

**Deletion.** `metaAdConnections` is `NOT_APPLICABLE` in `PURGE_IMPACT_MAP` (no ledger, deal or application reference) and is appended to `ORGANIZATION_DELETION_STEPS` next to the other ads tables, so org hard delete removes the sealed token. Disconnect keeps the row (without secret) and the account, campaign and insight history.

**Permission policy.** Connecting, selecting and disconnecting are owner-only. A separate "Manage ad connection" permission (D7 follow-up) is a later decision and is not added here. Holders of `view:ads_performance` read status and accounts but not the pending picker list.

**Where each rule is tested.** Files are in `convex/ads/`; the quoted names are `describe` blocks.

| Rule | Test |
|---|---|
| I1, I5 | `metaConnection.scrum1171.test.ts` "owner and pilot gates"; `metaConnectionHardening.scrum1171.test.ts` "authority is re-checked where it is written" |
| I2 | `metaConnection.scrum1171.test.ts` "secret handling"; `metaConnectionHardening.scrum1171.test.ts` "connect request parsing…" and "log hygiene" |
| I3 | `metaConnection.scrum1171.test.ts` "read-only token"; `metaConnectionHardening.scrum1171.test.ts` "the permission list is read to its last page" and "a paging value of the wrong shape…" |
| I4 | `metaAdsCrypto.test.ts`; `convex/domains/ai/keyCrypto.legacyFixture.test.ts` |
| I6 | `metaConnection.scrum1171.test.ts` and `metaHealth.scrum1171.test.ts` "generation fence…"; `metaConnectionHardening.scrum1171.test.ts` "disconnect before the first connect finishes" |
| I7, health cron | `metaHealth.scrum1171.test.ts` "health transitions" and "daily cron"; `metaConnectionHardening.scrum1171.test.ts` "a health result is re-checked when it is written" and "the daily fan-out" |
| Accounts | `metaConnection.scrum1171.test.ts` "selection"; `metaConnectionHardening.scrum1171.test.ts` "selection follows the current enumeration" |
| Audit | `metaConnectionHardening.scrum1171.test.ts` "audit trail" |

## Considered Options

- **OAuth with Facebook Login for Business.** Rejected by the owner. It needs an app id and secret in the repository, a callback with browser and actor binding, a shared-app deauthorization and deletion contract, and a cross-portfolio asset grant that could not be verified for Bloom Cars (design attack A1, A7, A10, A11). A system-user token in the dealer's own portfolio uses Standard Access and needs no App Review.
- **Reuse `AI_KEY_ENCRYPTION_KEY` with an `ads:` AAD.** Rejected: it couples two credential lifecycles.
- **Change `keyCrypto.ts` to take an AAD prefix.** Rejected: the existing AAD bytes are part of stored data, and the refactor adds risk for no gain.
- **Validate the token on every read instead of storing health.** Rejected: it spends Meta calls on the request path and hides history.

## Consequences

- The owner must issue a read-only, non-expiring system-user token. Meta decides token expiry, so a token that expires moves the connection to `lost` and the owner reconnects.
- A deployment without `META_ADS_ENCRYPTION_KEY` or `META_ADS_PILOT_ORG_IDS` refuses every entry. Both are set on the deployment, not in the repository.
- When a connection becomes `lost`, accounts that were not deselected become `lost` with the same reason. They return to `healthy` on the next complete enumeration that finds them. A reconnect is one: it applies its account list to the already selected accounts in the same transaction, so an account the new token cannot read is `lost` at once.
- `disconnect` leaves the accounts' own statuses as they were. The connection status is the truth about whether AutoFlow can read them.
- No D8 owner notification ships in S2; the status query and `lastCheckedAt` are what the later card reads.
- This ADR amends [the S1 read-only ADR](2026-12-21-scrum1171-ads-ai-recommends-read-only-meta.md): the scopes are `ads_read` (and `leads_retrieval` when S4 needs it), without `pages_manage_ads`.
