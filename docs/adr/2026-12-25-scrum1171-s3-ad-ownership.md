# On a shared ad account, an ad counts as the dealership's only when its creative proves it

Status: accepted for SCRUM-1171 slice S3a (the ownership check). S3b (sync) and S3c (owner decisions) are later slices and are not built.

A dealership's ads can run from an ad account that other businesses also use. Showing the account's total would report other businesses' spend as the dealership's, and storing their ads would keep data that does not belong to it. The owner confirmed this for the pilot.

## Decision

### Identity

- The organization owner confirms one Facebook Page id and, optionally, one Instagram account id (`ads/metaOwnershipCheck.confirmIdentity`). Both are 5 to 32 digits.
- The status query offers the org's connected Facebook Page (`orgSettings.facebookPageId` and name) to the owner as a prefill. Nothing is assumed. The stored Instagram ids are not reused: Meta does not document that they equal the ads `instagram_user_id`.
- AutoFlow never lists Pages found on ads as choices. That would show other businesses' Pages.
- A call sets the whole identity: an omitted Instagram id removes it. A change of either id moves `identityVersion`, which never goes back, and writes an audit row.
- A Page another organization has confirmed, or has connected to Facebook (the `assertFacebookPageFree` pattern, SCRUM-622), is refused with a text that does not say who holds it.
- A reconnect keeps the identity. A disconnect releases it and keeps the version.

### Classification

Each ad is `ours`, `not_ours` or `unknown` (`ads/metaAdOwnership.ts`). The first matching rule wins:

1. The creative is missing, unreadable or malformed (an id that is not digits, an empty string, a field-level error): `unknown`.
2. The ad names a partner or sponsor that is not ours, or a partnership that names nobody: `unknown`.
3. One signal is ours and another is not: `unknown`.
4. A Page signal, or the confirmed Instagram id, is ours: `ours`.
5. A Page signal is present and none is ours: `not_ours`.
6. Anything else, including no signal at all or only an Instagram id that is not ours: `unknown`.

A missing field is never read as "not ours". The Instagram id is compared only when the owner confirmed one.

Page signals are `creative.actor_id` and the Page part of `creative.effective_object_story_id` (`<page>_<post>`; reading the Page from that prefix is our inference, not documented). `object_story_spec` and the ad set's `promoted_object` are not read: they need more calls and can return another business's ad text and links.

### What is read

`GET /act_<id>/ads` with the ad id and identity fields only, every status that can be listed (`DELETED` cannot), 100 per page, at most 50 pages. No name, text, picture or spend. A read that is incomplete, malformed or refused gives no counts.

### What is stored

Per selected account: three counts, the numbers of the `unknown` ads (at most 100, with the true count), the time, and the connection generation and identity version it ran under. About a `not_ours` ad nothing but its place in the count. A failed read stores only a fixed reason code and leaves the earlier result with its date.

These are optional fields on the existing `metaAdConnections` and `metaAdAccounts` rows, so the purge map and the organization deletion steps already cover them.

### Fences and limits

- The result is written only if the connection generation, the identity version, the pilot list, the organization (exists, not suspended) and the account's selection are still as they were. Otherwise it is dropped.
- A result from an older generation or identity version is returned as out of date and without its ad numbers.
- One check per identity and connection every 10 minutes. A run stops starting reads after 8 minutes and reports the rest `incomplete`, so two runs do not overlap.
- The check changes no connection or account status. A token that lost access shows up in the S2 health check.
- Holders of `view:ads_performance` read counts. Ids and the prefill are for the owner only.

### Error codes

Per [Graph API error handling](https://developers.facebook.com/docs/graph-api/guides/error-handling/): 10 and 200 to 299 mean a permission is missing; 1, 2, 341 and 368 are temporary. 80014 is a rate-limit code ([rate limiting](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/)). Before this change these were reported as a malformed answer (or, on a 5xx, transient).

- 10 and 200 to 299: `access_missing`. On the account list (connect and health check) the connection is `lost`. In the ownership check it only fails that account.
- 1 and 2: `transient`. 341, 368 and 80014: `throttled`.
- 100 (invalid parameter or field): `request_refused`, kind `failed`, never `lost`. It was `malformed` (or `transient` on a 5xx). Connect still says Meta could not be reached; the health check stores the new code.

## Slices

| Slice | Content |
|---|---|
| S3a | This record: error codes, identity, classification, counts and unknown numbers |
| S3b (later) | Daily sync of `ours` ads: names, campaigns, figures, freshness per account. A campaign's spend is the sum of its `ours` ads. `spend` is parsed from decimal text into minor units without floating point, never with Meta's currency offset. The last 28 days are read again |
| S3c (later) | Owner decisions on `unknown` ads, stored with who and when, dropped if a later read proves the opposite. Rate and target settings |

S3b starts only after S3a has given the right answer on the real account. One fact cannot be proven without a real token: whether `ads_read` alone returns the identity fields. If it does not, every ad is `unknown` and no wrong figure is shown.

## Questions for the first real token

1. Does `ads_read` alone return `actor_id`, `effective_object_story_id` and `instagram_user_id`?
2. Do the confirmed ads all come out as `ours`, and the others as `not_ours`?
3. How many ads does the account hold, paused and archived ones included?

Only fields in Meta's creative field table are requested, because one refused field would fail every check. A refused field or parameter is reported as `request_refused`.

## Known limits

- An Instagram-only partnership is noticed only through `branded_content`. `instagram_branded_content` is shown in Meta's partnership ads pages but is not in the creative field table, so it is not requested.
- Connecting a Facebook Page does not check ads identity claims, and two organizations may confirm the same Instagram id.
- The pattern recommended by Convex for client calls is [a mutation that schedules an action](https://docs.convex.dev/understanding/best-practices/). The check is a direct action so that the owner gets the outcome in one call; the start mutation records the attempt and authorizes it in one transaction.

## Considered options

- Filter by campaign name. Rejected: names are typed by people and change.
- Ask Meta to filter by Page. Not documented for the ads list.
- Let the owner tick each ad, with no rule. Rejected: a new ad would be missing until somebody noticed.
- Show the account total with a warning. Rejected: the figure would be wrong.

Sources: [ad creative](https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-creative), [paging](https://developers.facebook.com/docs/graph-api/results/), [ad object status](https://developers.facebook.com/documentation/ads-commerce/marketing-api/best-practices/manage-your-ad-object-status).
