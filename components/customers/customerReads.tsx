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
 * page, and an answer that is being read again stays in view until the new one is here.
 */
type OrgId = Id<"organizations">;
const HOUR_MS = 3_600_000;

/** The moment "late" is asked about: it moves on once a day, so an open page is not read again all day. */
export function useAsOf(): number | null {
  const settings = useOrgSettings();
  const now = useNow();
  const waiting = settings === undefined;
  const hour = Math.floor(now / HOUR_MS) * HOUR_MS;
  // Without the settings the dealership's own midnight is not known here, only on the server: ask every hour.
  let moment = { period: `hour ${hour}`, at: hour };
  if (settings) {
    const { year, month, day } = calendarDateInTimeZone(resolveOrgTimeZone(settings.timezone), now);
    moment = { period: `day ${year}-${month}-${day}`, at: now };
  }
  const [held, setHeld] = useState(moment);
  if (!waiting && held.period !== moment.period) setHeld(moment);
  return waiting ? null : held.at;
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

function ReadTotals({ orgId, asOf, onRead }: Readonly<{ orgId: OrgId; asOf: number; onRead: (read: Totals) => void }>) {
  return <Told value={useQuery(api.customerFacts.totals, { orgId, asOf })} onTold={onRead} />;
}

export type TotalsRead = Readonly<{ value: Totals | "failed" | undefined; retry: () => void; reader: ReactNode }>;

/** How many customers there are and, for who may see money, what they owe. */
export function useTotals(orgId: OrgId, asOf: number | null): TotalsRead {
  const [value, setValue] = useState<Totals | "failed">();
  const [attempt, setAttempt] = useState(0);
  const failed = useCallback(() => setValue("failed"), []);
  return {
    value,
    retry: () => {
      setValue(undefined);
      setAttempt((count) => count + 1);
    },
    reader: asOf !== null && (
      <Contained key={attempt} onFailed={failed}>
        <ReadTotals orgId={orgId} asOf={asOf} onRead={setValue} />
      </Contained>
    ),
  };
}

type Asked = Readonly<{ orgId: OrgId; ids: CustomerId[]; asOf: number }>;

function ReadFacts({ orgId, ids, asOf, onRead }: Asked & Readonly<{ onRead: (ids: CustomerId[], read: ListFacts) => void }>) {
  const read = useQuery(api.customerFacts.forList, { orgId, customerIds: ids, asOf });
  const told = useCallback((answer: ListFacts) => onRead(ids, answer), [ids, onRead]);
  return <Told value={read} onTold={told} />;
}

function FactsPart({ onRead, onFailed, ...asked }: Asked & Readonly<{
  onRead: (ids: CustomerId[], read: ListFacts) => void;
  onFailed: (ids: CustomerId[]) => void;
}>) {
  const { ids } = asked;
  const failed = useCallback(() => onFailed(ids), [ids, onFailed]);
  return (
    <Contained onFailed={failed}>
      <ReadFacts {...asked} onRead={onRead} />
    </Contained>
  );
}

export type FactsRead = Readonly<{ facts: Facts; failed: boolean; retry: () => void; reader: ReactNode }>;

/** What each customer in view owes and has open. `reads` are the groups of customers asked about together. */
export function useFacts(orgId: OrgId, reads: CustomerId[][], asOf: number | null): FactsRead {
  const [facts, setFacts] = useState<Facts>(new Map());
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onRead = useCallback((ids: CustomerId[], { rows, currency }: ListFacts) => {
    const found = new Map(rows.map((row): [string, Fact] => [row.customerId, { ...row, currency }]));
    // The server leaves out whoever it had no room to check.
    setFacts((held) => new Map([...held, ...ids.map((id): [string, Fact] => [id, found.get(id) ?? "unchecked"])]));
  }, []);
  const onFailed = useCallback((ids: CustomerId[]) => {
    setFacts((held) => new Map([...held, ...ids.map((id): [string, Fact] => [id, "unchecked"])]));
    setFailed(true);
  }, []);
  // The same customers in the same order are the same question, whatever else about them changed.
  const asked = JSON.stringify(reads);
  const groups = useMemo(() => JSON.parse(asked) as CustomerId[][], [asked]);
  return {
    facts,
    failed,
    retry: () => {
      setFacts((held) => new Map([...held].filter(([, fact]) => fact !== "unchecked")));
      setFailed(false);
      setAttempt((count) => count + 1);
    },
    reader:
      asOf !== null &&
      groups.map((ids) => (
        <FactsPart key={`${attempt}:${ids[0]}`} orgId={orgId} ids={ids} asOf={asOf} onRead={onRead} onFailed={onFailed} />
      )),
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

function ReadSearch({ orgId, words, onRead }: Readonly<{ orgId: OrgId; words: string; onRead: (words: string, found: Customer[]) => void }>) {
  const found = useQuery(api.customers.search, { orgId, search: words });
  const told = useCallback((customers: Customer[]) => onRead(words, customers), [words, onRead]);
  return <Told value={found} onTold={told} />;
}

/** The server compares a single letter only with the newest customers, so a search starts at two. */
export const SEARCH_LETTERS = 2;
/** `customers.search` answers with at most this many. */
export const SEARCH_LIMIT = 50;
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
