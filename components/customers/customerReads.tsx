"use client";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { useNow } from "@/components/page-kit/When";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { calendarDateInTimeZone, resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import type { Customer, CustomerId, Fact, Facts, ListFacts, Totals } from "./customerView";

/**
 * The reads beside the list of names. `useQuery` throws a failed read while rendering, so each has a
 * small component of its own that only hands its answer up: when one fails, the names stay on the
 * page, and an answer that is being read again the same day stays in view until the new one is here.
 */
type OrgId = Id<"organizations">;
const QUARTER_MS = 900_000;

/** The day "late" is about, and the moment sent to the server for it. An answer for another day is not shown. */
export type AsOf = Readonly<{ day: string; at: number }>;

/** `at` moves on once a day, so an open page is not read again all day. */
export function useAsOf(): AsOf | null {
  const settings = useOrgSettings();
  const now = useNow();
  const waiting = settings === undefined;
  const dayIn = (timeZone: string, at: number) => {
    const { year, month, day } = calendarDateInTimeZone(timeZone, at);
    return `${year}-${month}-${day}`;
  };
  // Without the settings the dealership's own midnight is known only on the server. The day is then this
  // device's, asked about again every quarter of an hour: no time zone starts its day between two quarters.
  const quarter = Math.floor(now / QUARTER_MS) * QUARTER_MS;
  const moment = settings
    ? { day: dayIn(resolveOrgTimeZone(settings.timezone), now), at: now, again: 0 }
    : { day: dayIn(resolveOrgTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone), quarter), at: quarter, again: quarter };
  const [held, setHeld] = useState(moment);
  if (!waiting && (held.day !== moment.day || held.again !== moment.again)) setHeld(moment);
  return waiting ? null : held;
}

/** Hands an answer up once it is here. */
function Told<T>({ value, onTold }: Readonly<{ value: T | undefined; onTold: (value: T) => void }>) {
  useEffect(() => {
    if (value !== undefined) onTold(value);
  }, [value, onTold]);
  return null;
}

function Contained({ children, onFailed }: Readonly<{ children: ReactNode; onFailed: () => void }>) {
  return (
    <MoneySurfaceErrorBoundary fallback={<Told value={onFailed} onTold={call} />}>{children}</MoneySurfaceErrorBoundary>
  );
}
const call = (act: () => void) => act();

type ReadOf<T> = T | "failed";
type OnTotals = (day: string, read: ReadOf<Totals>) => void;

function ReadTotals({ orgId, asOf: { day, at }, onRead }: Readonly<{ orgId: OrgId; asOf: AsOf; onRead: OnTotals }>) {
  const read = useQuery(api.customerFacts.totals, { orgId, asOf: at });
  const told = useCallback((totals: Totals) => onRead(day, totals), [day, onRead]);
  return <Told value={read} onTold={told} />;
}

function TotalsPart({ orgId, asOf, onRead }: Readonly<{ orgId: OrgId; asOf: AsOf; onRead: OnTotals }>) {
  const { day } = asOf;
  const failed = useCallback(() => onRead(day, "failed"), [day, onRead]);
  return (
    <Contained onFailed={failed}>
      <ReadTotals orgId={orgId} asOf={asOf} onRead={onRead} />
    </Contained>
  );
}

export type TotalsRead = Readonly<{ value: ReadOf<Totals> | undefined; retry: () => void; reader: ReactNode }>;

/** How many customers there are and, for who may see money, what they owe. */
export function useTotals(orgId: OrgId, asOf: AsOf | null): TotalsRead {
  const [answer, setAnswer] = useState<{ day: string; read: ReadOf<Totals> }>();
  const [attempt, setAttempt] = useState(0);
  const onRead = useCallback<OnTotals>((day, read) => setAnswer({ day, read }), []);
  return {
    value: answer && answer.day === asOf?.day ? answer.read : undefined,
    retry: () => {
      setAnswer(undefined);
      setAttempt((count) => count + 1);
    },
    // A new moment is a new read, also after the last one failed.
    reader: asOf && <TotalsPart key={`${attempt}:${asOf.at}`} orgId={orgId} asOf={asOf} onRead={onRead} />,
  };
}

type Asked = Readonly<{ orgId: OrgId; ids: CustomerId[]; asOf: AsOf }>;
type OnFacts = (asOf: AsOf, ids: CustomerId[], read: ReadOf<ListFacts>) => void;

function ReadFacts({ orgId, ids, asOf, onRead }: Asked & Readonly<{ onRead: OnFacts }>) {
  const read = useQuery(api.customerFacts.forList, { orgId, customerIds: ids, asOf: asOf.at });
  const told = useCallback((answer: ListFacts) => onRead(asOf, ids, answer), [asOf, ids, onRead]);
  return <Told value={read} onTold={told} />;
}

function FactsPart({ onRead, ...asked }: Asked & Readonly<{ onRead: OnFacts }>) {
  const { ids, asOf } = asked;
  const failed = useCallback(() => onRead(asOf, ids, "failed"), [asOf, ids, onRead]);
  return (
    <Contained onFailed={failed}>
      <ReadFacts {...asked} onRead={onRead} />
    </Contained>
  );
}

export type FactsRead = Readonly<{ facts: Facts; failed: boolean; retry: () => void; reader: ReactNode }>;
/** The answers for one day. `failed` is about the reads of the newest moment. */
type DayFacts = Readonly<{ asOf: AsOf; facts: Facts; failed: boolean }>;
const NO_FACTS: Facts = new Map();

/** What each customer in view owes and has open. `reads` are the groups of customers asked about together. */
export function useFacts(orgId: OrgId, reads: CustomerId[][], asOf: AsOf | null): FactsRead {
  const [held, setHeld] = useState<DayFacts>();
  const [attempt, setAttempt] = useState(0);
  const onRead = useCallback<OnFacts>((moment, ids, read) => {
    const found = new Map(
      read === "failed" ? [] : read.rows.map((row): [string, Fact] => [row.customerId, { ...row, currency: read.currency }]),
    );
    // The server leaves out whoever it had no room to check.
    const answered = ids.map((id): [string, Fact] => [id, found.get(id) ?? "unchecked"]);
    setHeld((last) => {
      const today = last?.asOf.day === moment.day ? last.facts : NO_FACTS;
      const failed = read === "failed" || (last?.asOf.at === moment.at && last.failed);
      return { asOf: moment, facts: new Map([...today, ...answered]), failed };
    });
  }, []);
  // The same customers in the same order are the same question, whatever else about them changed.
  const asked = JSON.stringify(reads);
  const groups = useMemo(() => JSON.parse(asked) as CustomerId[][], [asked]);
  const today = held && held.asOf.day === asOf?.day ? held : undefined;
  return {
    facts: today?.facts ?? NO_FACTS,
    failed: today?.failed ?? false,
    retry: () => {
      setHeld((last) => last && { ...last, facts: new Map([...last.facts].filter(([, fact]) => fact !== "unchecked")), failed: false });
      setAttempt((count) => count + 1);
    },
    reader:
      asOf &&
      groups.map((ids) => <FactsPart key={`${attempt}:${asOf.at}:${ids[0]}`} orgId={orgId} ids={ids} asOf={asOf} onRead={onRead} />),
  };
}

function ReadCustomer({ orgId, id, onRead }: Readonly<{ orgId: OrgId; id: CustomerId; onRead: (id: string, read: Customer) => void }>) {
  const read = useQuery(api.customers.get, { orgId, customerId: id });
  const told = useCallback((customer: Customer) => onRead(id, customer), [id, onRead]);
  return <Told value={read} onTold={told} />;
}

export type OneRead = Readonly<{ customer: Customer | "failed" | undefined; reader: ReactNode }>;

/** One customer who is not in the page of the list read so far: the one a link names. */
export function useOneCustomer(orgId: OrgId, id: string | null): OneRead {
  const [answer, setAnswer] = useState<{ id: string; customer: Customer | "failed" }>();
  const onRead = useCallback((asked: string, customer: Customer) => setAnswer({ id: asked, customer }), []);
  const failed = useCallback(() => id && setAnswer({ id, customer: "failed" }), [id]);
  return {
    customer: answer && answer.id === id ? answer.customer : undefined,
    reader: id && (
      <Contained key={id} onFailed={failed}>
        {/* An id that is no customer's is refused by the server, which reads as a link that does not open. */}
        <ReadCustomer orgId={orgId} id={id as CustomerId} onRead={onRead} />
      </Contained>
    ),
  };
}

/** The server compares a single letter only with the newest customers, so a search starts at two. */
export const SEARCH_LETTERS = 2;
/** `customers.search` answers with at most this many. */
export const SEARCH_LIMIT = 50;

/** Those whose name has every word that was typed come first. */
function fullNamesFirst(words: string, found: Customer[]): Customer[] {
  const parts = words.toLowerCase().split(/\s+/);
  const hasAll = ({ firstName, lastName }: Customer) => {
    const name = `${firstName} ${lastName}`.toLowerCase();
    return parts.every((part) => name.includes(part));
  };
  const once = [...new Map(found.map((one) => [one._id, one])).values()];
  return [...once.filter(hasAll), ...once.filter((one) => !hasAll(one))].slice(0, SEARCH_LIMIT);
}

/**
 * The server fills its answer with everybody who has the first name before it looks at family names. When that
 * leaves no room, the last word is looked up alone, so that a whole name still finds its customer.
 */
function ReadSearch({ orgId, words, onRead }: Readonly<{ orgId: OrgId; words: string; onRead: (words: string, found: Customer[]) => void }>) {
  const found = useQuery(api.customers.search, { orgId, search: words });
  const lastWord = words.split(/\s+/).at(-1) ?? words;
  const crowded = found !== undefined && found.length >= SEARCH_LIMIT && lastWord !== words && lastWord.length >= SEARCH_LETTERS;
  const byLastWord = useQuery(api.customers.search, crowded ? { orgId, search: lastWord } : "skip");
  const answer = useMemo(() => {
    if (!found || (crowded && !byLastWord)) return undefined;
    return fullNamesFirst(words, [...found, ...(byLastWord ?? [])]);
  }, [found, crowded, byLastWord, words]);
  const told = useCallback((customers: Customer[]) => onRead(words, customers), [words, onRead]);
  return <Told value={answer} onTold={told} />;
}

const TYPING_PAUSE_MS = 250;

export type SearchRead = Readonly<{
  typed: string;
  setTyped: (typed: string) => void;
  /** Something is being looked for, so the list shows who was found. */
  on: boolean;
  /** Who was found, for the words before while the new ones are looked up. Undefined: nothing answered yet. */
  found: Customer[] | "failed" | undefined;
  /** `found` answers what is typed now. */
  settled: boolean;
  /** How far the search got. Only "Exhausted" is a whole answer: somebody missing from it was not found. */
  status: "LoadingFirstPage" | "Failed" | "CanLoadMore" | "Exhausted";
  retry: () => void;
  reader: ReactNode;
}>;

export function useCustomerSearch(orgId: OrgId): SearchRead {
  const [typed, setTyped] = useState("");
  const [words, setWords] = useState("");
  const [answer, setAnswer] = useState<{ words: string; found: Customer[] | "failed" }>();
  const [attempt, setAttempt] = useState(0);
  const wanted = typed.trim();
  const on = wanted.length >= SEARCH_LETTERS;
  useEffect(() => {
    const timer = setTimeout(() => setWords(wanted), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [wanted]);
  const onRead = useCallback((asked: string, found: Customer[]) => setAnswer({ words: asked, found }), []);
  const failed = useCallback(() => setAnswer({ words, found: "failed" }), [words]);
  const settled = answer?.words === wanted;
  return {
    typed,
    setTyped: (next) => {
      setTyped(next);
      // Whoever was found before does not come back when the next search starts.
      if (next.trim().length < SEARCH_LETTERS) setAnswer(undefined);
    },
    on,
    found: settled || answer?.found !== "failed" ? answer?.found : undefined,
    settled,
    status: settled && answer ? searchStatus(answer.found) : "LoadingFirstPage",
    retry: () => {
      setAnswer(undefined);
      setAttempt((count) => count + 1);
    },
    reader: on && words.length >= SEARCH_LETTERS && (
      <Contained key={`${attempt}:${words}`} onFailed={failed}>
        <ReadSearch orgId={orgId} words={words} onRead={onRead} />
      </Contained>
    ),
  };
}

function searchStatus(found: Customer[] | "failed"): SearchRead["status"] {
  if (found === "failed") return "Failed";
  return found.length < SEARCH_LIMIT ? "Exhausted" : "CanLoadMore";
}
