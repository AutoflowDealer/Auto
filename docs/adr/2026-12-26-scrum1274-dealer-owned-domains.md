# SCRUM-1274 · Connect an existing dealer domain

Proposed. The production switch stays off pending provider and routing verification.

## Role and invariant

Only a current member with WEBSITE_DOMAIN_MANAGE may request a connection or disconnect it. The websiteBuilder plan is required to start or check a connection. Removal remains available after losing the plan to let an authorized dealer retire the DNS link. The removal query returns only the exact name, public DNS challenge and disconnection state. The Settings layout remains owner-only under SCRUM-1207. The backend independently enforces WEBSITE_DOMAIN_MANAGE. Its scoped connection query returns the public DNS challenge, hostname, connection state and setup, readiness and publication flags. A domain permission does not grant page access or full website read access. Website viewers retain their existing read access. The server resolves the settings and provider identifier for the authorized organization. The client supplies neither a provider identifier nor an organization override.

A dealer keeps their platform address. Each connection is a non-primary alias of one organization's current publication. The public page and lead path check the same verified alias, expiry, publication, and template access. Analytics retains the existing draft attribution policy and rejects an unverified alias. The domain must be disconnected before organization deletion can enter a suspended purge. The owner and platform administrator paths share this precondition.

## Free usage and provider recovery

An exact TXT challenge precedes allocation. Include pending and suspended reservations in the 100-row local ceiling. For the non-Enterprise zone require both available quota and a provider-enforced hard cap within the included allowance. Missing evidence or a higher cap leaves creation blocked. The [Cloudflare quota](https://developers.cloudflare.com/cloudflare-for-platforms/cloudflare-for-saas/quotas-and-billing/) is otherwise a soft threshold. No purchase, automatic renewal, paid metadata or wildcard is involved.

After an uncertain creation, quarantine the reservation. A retry requires an empty, complete provider listing for that hostname after a grace period. If a record exists without a confirmed provider identifier, support must verify it in Cloudflare before cleanup. The app does not adopt or delete that record by name. Other dealerships still have access to remaining slots. Losing a deletion response is recoverable after confirmed absence. Local suspension precedes provider cleanup.

An active connection requires the exact CNAME, ongoing ownership proof, and both hostname and certificate active at Cloudflare. The backend schedules a new check after 12 hours and expires an unrefreshed alias at 24 hours. Scheduled mutations arm bounded retries before [single-shot actions](https://docs.convex.dev/scheduling/scheduled-functions). Changing the attempt makes old results ineligible.

## Verification and rollout

Count all local reservations, including requests that have yet to reach Cloudflare and removals awaiting confirmation. Check the provider's current usage independently. A request in one zone cannot establish usage in another. An uncertain response can leave a local reservation after the remote record is gone.

To pause enrollment, turn off `DEALER_DOMAIN_ROUTING_READY`. Retain the same zone and scoped credentials while owners disconnect existing addresses. Removal still checks the organization, claim, zone and provider record. A missing credential or a changed zone leaves the reservation suspended until an operator restores the original binding and the owner retries. Scheduled refreshes stop while enrollment is disabled. Existing aliases can remain live until suspension or expiry.

See convex/ownedDomains.test.ts, components/settings/website/OwnedAddress.test.tsx and the website door census. Simulated provider responses do not certify the deployed platform, its concurrency behavior, or a real TLS certificate. Before enabling, verify scoped backend credentials, the effective non-Enterprise cap, custom hostname routing through the dealer Worker, service route exclusions and an authorized test hostname end to end. Keep routing disabled if any of these remain uncertain.
