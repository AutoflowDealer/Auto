import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { PERMISSIONS as P } from "@/lib/permissions";
import { parseTypedAmount } from "@/lib/moneyDisplay";
import { PERCENT_DECIMAL_PLACES } from "@/lib/financingEconomics";

export type ServerPerson = FunctionReturnType<typeof api.memberships.list>["page"][number];
/** "unread": the list says "UNKNOWN", and the roles were not read, so nobody can say that it was deleted. */
export type Person = ServerPerson & { roleState: "live" | "deleted" | "unread" };
export type Role = FunctionReturnType<typeof api.roles.list>[number];
export type Usage = FunctionReturnType<typeof api.subscriptions.getUsageStats>;
export type Me = NonNullable<FunctionReturnType<typeof api.memberships.getMyMembership>>;
type T = (key: string) => string;

/** A read beside the list: its failure is said where its answer would be, and leaves the rest of the page. */
export type SideRead<Answer> = Answer | "loading" | "failed";
export const answered = <Answer extends object>(read: SideRead<Answer>): Answer | null => (typeof read === "string" ? null : read);

/** The roles every dealership starts with. Any other name was typed by an owner and is shown as it is. */
const READY_ROLES = new Set(["OWNER", "MANAGER", "SALES", "RECEPTION", "ACCOUNTANT", "SENIOR_ACCOUNTANT"]);
export const roleLabel = (name: string, t: T) => (READY_ROLES.has(name) ? t(name) : name);

/** What `memberships.list` says in place of the name of a deleted role. An owner may also give a role this name. */
const UNNAMED_ROLE = "UNKNOWN";
export const hasUnnamedRole = (person: ServerPerson) => person.roleName === UNNAMED_ROLE;
export function withRole(person: ServerPerson, roles: SideRead<Role[]>): Person {
  if (!hasUnnamedRole(person)) return { ...person, roleState: "live" };
  const known = answered(roles);
  if (!known) return { ...person, roleState: "unread" };
  return { ...person, roleState: known.some((role) => role._id === person.roleId) ? "live" : "deleted" };
}
export const hasLostRole = (person: Person) => person.roleState === "deleted";
export function roleOf(person: Person, t: T): string {
  if (person.roleState === "live") return roleLabel(person.roleName, t);
  return t(person.roleState === "deleted" ? "CrewRoleDeleted" : "CrewRoleUnread");
}

/** The address the server makes up for a login without one (convex/utils/tenancy.ts). */
const MADE_UP_EMAIL = /^no-email-.*@autoflow\.local$/i;
export const emailOf = (person: Person): string | null =>
  !person.userEmail || MADE_UP_EMAIL.test(person.userEmail) ? null : person.userEmail;
/** The server gives a login without a name its email as the name, and that may be the made-up one. */
export const nameOf = (person: Person, t: T) => (MADE_UP_EMAIL.test(person.userName) ? t("CrewNoName") : person.userName);
/** The line under the name: the email, unless it already stands as the name. */
export const emailLine = (person: Person, t: T): string | null => {
  const email = emailOf(person);
  return email === person.userName ? null : (email ?? t("CrewNoEmail"));
};
/** For the small caption under a face. */
export const shortNameOf = (person: Person, t: T) => (MADE_UP_EMAIL.test(person.userName) ? t("CrewNoName") : person.userName.trim().split(/\s+/)[0]);

/** The main things a role allows, in the order they are read out. Everything else is on the roles page. */
const ABILITIES = [
  ["vehicles", P.VIEW_VEHICLES],
  ["cost", P.VIEW_COST_PRICE],
  ["leads", P.VIEW_LEADS],
  ["customers", P.VIEW_CUSTOMERS],
  ["sales", P.VIEW_SALES],
  ["sell", P.CREATE_SALES],
  ["approve", P.APPROVE_REQUESTS],
  ["finance", P.VIEW_FINANCE],
  ["payroll", P.VIEW_PAYROLL],
  ["commissions", P.VIEW_COMMISSIONS],
  ["reports", P.VIEW_REPORTS],
  ["team", P.MANAGE_USERS],
] as const;
type Ability = `CrewDo_${(typeof ABILITIES)[number][0]}`;

/**
 * An owner's role, by the server's mark. An older one has no mark: the server knows it by its name and its permissions
 * (`isSystemOwnerRole` in convex), and here the name is enough. At worst the page offers one role too few.
 */
export const isOwnerRole = (role: Pick<Role, "isSystemOwnerRole" | "name">) => role.isSystemOwnerRole ?? role.name === "OWNER";
const allows = (role: Role, permission: string) => role.isSystemOwnerRole === true || role.permissions.includes(permission);

export function abilitiesOf(role: Role): { can: Ability[]; cannot: Ability[] } {
  const can: Ability[] = [];
  const cannot: Ability[] = [];
  for (const [name, permission] of ABILITIES) (allows(role, permission) ? can : cannot).push(`CrewDo_${name}`);
  return { can, cannot };
}

/** What a person gains and loses by going from one role to another. */
export function abilitiesMoved(from: Role, to: Role): { gains: Ability[]; loses: Ability[] } {
  const before = abilitiesOf(from).can;
  const after = abilitiesOf(to).can;
  return { gains: after.filter((one) => !before.includes(one)), loses: before.filter((one) => !after.includes(one)) };
}

/** `assertCanGrantRole` and `requireOwnerForOwnerRole` in convex/memberships.ts. */
export function rolesIMayGive(me: Me, roles: readonly Role[]): Role[] {
  if (me.isSystemOwnerRole) return [...roles];
  return roles.filter((role) => !isOwnerRole(role) && role.permissions.every((one) => me.permissions.includes(one)));
}
export const rolesBelowOwner = (roles: readonly Role[]) => roles.filter((role) => !isOwnerRole(role));

export type WhyNot = "CrewWhyOwnOwner" | "CrewWhyOwnRole" | "CrewWhyOwner" | "CrewWhyRoleGone";
/** What the server would let me do to this person. A reason stands in for an action that is not offered. */
export type Offers = {
  /** The rate and the leads. */
  manage: boolean;
  role: true | WhyNot | null;
  remove: true | WhyNot | null;
  handOver: boolean;
};

export function offersFor(me: Me, person: Person): Offers {
  const manage = me.permissions.includes(P.MANAGE_USERS);
  const self = person.userId === me.userId;
  const theyOwn = person.isSystemOwnerRole;
  const iOwn = me.isSystemOwnerRole;
  const lost = hasLostRole(person);
  const handOver = iOwn && !self && !theyOwn && !lost;
  if (!manage) return { manage, role: null, remove: null, handOver };
  if (theyOwn && self) return { manage, role: "CrewWhyOwnOwner", remove: "CrewWhyOwnOwner", handOver };
  if (theyOwn && !iOwn) return { manage, role: "CrewWhyOwner", remove: "CrewWhyOwner", handOver };
  if (self) return { manage, role: "CrewWhyOwnRole", remove: true, handOver };
  return { manage, role: lost ? "CrewWhyRoleGone" : true, remove: true, handOver };
}

export type MemberWindow = "role" | "rate" | "remove" | "handOver";

/** Why an open window may not stay: its action stopped being offered. Null while it may. */
export function whyEnded(opened: MemberWindow, offers: Offers): WhyNot | "CrewRefAllowed" | null {
  // Handing over ends its own offer by succeeding, so its window waits for the server's answer.
  if (opened === "handOver") return null;
  const offer = opened === "rate" ? offers.manage : offers[opened];
  if (offer === true) return null;
  return offer || "CrewRefAllowed";
}

/** A typed rate, or why it is not one. What is stored comes back exactly when its text was left alone. */
export function readRate(text: string, stored: number): number | "CrewRateEmpty" | "CrewRateBad" | "CrewRatePrecise" {
  const typed = text.trim();
  if (!typed) return "CrewRateEmpty";
  if (typed === String(stored)) return stored;
  const { minor, tooPrecise } = parseTypedAmount(typed, PERCENT_DECIMAL_PLACES);
  if (tooPrecise) return "CrewRatePrecise";
  if (minor === null || minor > 100 * 10 ** PERCENT_DECIMAL_PLACES) return "CrewRateBad";
  return minor / 10 ** PERCENT_DECIMAL_PLACES;
}

export const SORTS = ["joined", "name", "nameBack", "role", "used", "idle"] as const;
export type Sort = (typeof SORTS)[number];

/** People whose role was deleted come first in every order: they are the ones who need something. */
export function sorted(people: readonly Person[], by: Sort, t: T, locale: string): Person[] {
  const words = new Intl.Collator(locale);
  const name = (a: Person, b: Person) => words.compare(nameOf(a, t), nameOf(b, t));
  const used = (person: Person) => person.lastSeenAt ?? 0;
  const orders: Record<Sort, (a: Person, b: Person) => number> = {
    joined: () => 0,
    name,
    nameBack: (a, b) => name(b, a),
    role: (a, b) => words.compare(roleOf(a, t), roleOf(b, t)) || name(a, b),
    used: (a, b) => used(b) - used(a),
    idle: (a, b) => used(a) - used(b),
  };
  return [...people].sort((a, b) => Number(hasLostRole(b)) - Number(hasLostRole(a)) || orders[by](a, b));
}
