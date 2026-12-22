# The Settings page's doors keep each page's own permission

Status: accepted for SCRUM-1209 (part of SCRUM-1207).
ADR required before a permission PR by SCRUM-760 c24361. Tests: `components/settings/SettingsDoors.test.tsx`, `lib/navigation.test.ts`.

## Decision

The settings links leave the side bar. One Settings entry opens `/settings`, a page of doors. The links stay in
`lib/navigation.ts` (`settingsNavigation`) with their existing `ownerOnly` rule; a `door` field only says where a link is drawn.
`visibleSettingsDoors` filters them with `isNavItemVisible`, the rule the side bar already used. The entry has no rule of its own.
`/settings` sits under `settings/layout.tsx`, so the existing `RoleGuard ownerOnly` covers it. No server function changes.

## Invariant

For every role, the settings pages reachable after the change are the settings pages reachable before it. The Settings entry
shows if and only if at least one door does, and every `/settings/*` item in the list is a door with the route's own rule.

| Role | Settings links before | Doors after | Settings entry |
|---|---|---|---|
| Qualified owner role, whatever its name or permissions | 12, counting Billing in the plan card | the same 12 | shown |
| Manager, sales, reception, accountant, senior accountant | none | none | hidden |
| Custom role with `view:settings` or `marketplace:settings` alone | none | none | hidden |
| Custom role holding every owner permission, or named OWNER without the qualified flag | none | none | hidden |

The doors are exactly the 12 pages the owner had links to before. Valuation companies gets no door here: nothing linked to it,
and its page is in English only. The owner can still open its address. Its door comes with the change that rebuilds the page.
Team is not a settings door: it keeps its own row under `manage:users`.

No menu shows a page its reader may not open. One old row broke this: Team showed for `manage:users`, but `/team` asks for
`view:users`, so a custom role holding only the first saw a link that refused it. The row now needs both (`pagePermission`).
Who can open Team does not change, and every built-in role that had the row keeps it.

The Settings page shows names and fixed descriptions only. It reads no setting, so it cannot show a value.

## Refused

- `/settings` typed by anyone else shows the existing "Access Not Allowed" panel and no doors.
- The page finder searches the filtered doors only, so it cannot name a page the member may not open.
- Doors to Roles and to Accounting settings, which the prototype draws here, are left out. They live inside Team and Accounting
  under other permissions, and adding them would show the entry to people the `/settings` guard refuses.
