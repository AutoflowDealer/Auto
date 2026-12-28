/**
 * The scripted backend and expenses screen of the NAVIGATION_RACE handler tests (SCRUM-350 LIFE-1): the ledger, the
 * outbox and the rows that the fake page shows. Each fault flips one fact of a correct product.
 */
import { ConvexError } from "convex/values";

export interface Faults {
  /** The interrupted request never reaches the backend (the page went first). */
  requestLost?: boolean;
  /** The interrupted request reaches the backend twice. */
  duplicateOnLand?: boolean;
  /** The interrupted request marks the original reversed and writes no reversal. */
  halfApplied?: boolean;
  /** The reloaded screen keeps listing a reversed expense. */
  staleRow?: boolean;
  /** History back does not leave the expenses screen. */
  backStaysPut?: boolean;
  /** History forward does not come back to the expenses screen. */
  forwardStaysAway?: boolean;
  /** History forward lands on another screen that also shows a Record Expense button. */
  forwardLandsElsewhere?: boolean;
  /** The click on Reverse & Delete fails inside the browser. */
  clickThrows?: boolean;
  /** The reason is never accepted, so the dialog is not armed (the row never opens). */
  rowMissing?: boolean;
  /** The reload fails. */
  reloadThrows?: boolean;
  /** The repeat from the returned screen fails because its dialog cannot be driven. */
  repeatUnreachable?: boolean;
  /** The posting is made in a currency other than the organization's. */
  wrongCurrency?: boolean;
  /** After a reload the list data has not arrived yet: no row, sentinel included, is shown. */
  listNeverLoads?: boolean;
  /** Fifty newer expenses, from the start or since the reload, leave the seeded one no room among the rows drawn. */
  crowded?: "from the start" | "after the reload";
  /** The search leaves every row where it was. */
  searchIgnored?: boolean;
  /** The reversal also reverses the other, unrelated posted expense. */
  sentinelTouched?: boolean;
  /** Once the reversal was clicked, the sentinel's ledger can no longer be read. */
  sentinelAfterReadFails?: boolean;
  /** The repeat's click fails inside the browser although the reloaded screen shows the expense. */
  repeatClickThrows?: boolean;
  /**
   * The seeded expense does not post inline. "drains": the outbox tick posts it after many ledger reads, with a
   * waiting row until then. "stuck": a waiting row that never posts. "failed": a failed row (raw error text).
   * "none": it never posts and nothing is queued.
   */
  queuedPost?: "drains" | "stuck" | "failed" | "none";
  /** The outbox cannot be read. */
  outboxUnreadable?: boolean;
  /** The newest PENDING page is full (200 rows), with or without the seeded expense's own row in it. */
  outboxPage?: "full";
}

/** Ledger reads of the seeded expense before the outbox tick posts a "drains" row; more than one settle phase reads. */
export const TICK_AFTER_READS = 60;
export const RAW_OUTBOX_REASON = "Waiting on a predecessor: customer 4471 deal D-93";
export const RAW_OUTBOX_ERROR = "Error: internal posting failure for customer 4471";

interface FakeEvent {
  sourceId: string;
  _id: string;
  eventType: string;
  status: string;
  reversalOfEventId: string | null;
  reversedByEventId: string | null;
  journalEntryId: string | null;
}

interface FakeLine {
  accountId: string;
  debitMinor: number;
  creditMinor: number;
  scale: number;
  currency: string;
}

export class World {
  readonly calls: string[] = [];
  readonly created: string[] = [];
  events: FakeEvent[] = [];
  journals: Record<string, FakeLine[]> = {};
  url = "about:blank";
  history: string[] = [];
  forward: string[] = [];
  phase: "closed" | "confirm" | "reversal" = "closed";
  reason = "";
  search = "";
  reloads = 0;

  constructor(readonly faults: Faults) {}

  private postSeeded(): void {
    const currency = this.faults.wrongCurrency ? "USD" : "JOD";
    this.events.push({
      sourceId: "exp1",
      _id: "e1",
      eventType: "EXPENSE_POSTED",
      status: "POSTED",
      reversalOfEventId: null,
      reversedByEventId: null,
      journalEntryId: "j1",
    });
    this.journals.j1 = [
      { accountId: "expense", debitMinor: 59_000, creditMinor: 0, scale: 3, currency },
      { accountId: "cash", debitMinor: 0, creditMinor: 59_000, scale: 3, currency },
    ];
  }

  call(name: string, args: Record<string, unknown>): unknown {
    this.calls.push(`owner:${name}`);
    switch (name) {
      case "orgSettings:get":
        return { currency: "JOD" };
      case "expenses:create": {
        this.created.push(String(args.title));
        if (this.created.length === 2) {
          this.events.push({
            sourceId: "exp2",
            _id: "s1",
            eventType: "EXPENSE_POSTED",
            status: "POSTED",
            reversalOfEventId: null,
            reversedByEventId: null,
            journalEntryId: "sj1",
          });
          this.journals.sj1 = [
            { accountId: "expense", debitMinor: 61_000, creditMinor: 0, scale: 3, currency: "JOD" },
            { accountId: "cash", debitMinor: 0, creditMinor: 61_000, scale: 3, currency: "JOD" },
          ];
          return "exp2";
        }
        if (this.faults.queuedPost) return "exp1";
        this.postSeeded();
        return "exp1";
      }
      case "accountingOutbox:listPending": {
        if (this.faults.outboxUnreadable) throw new Error("outbox unavailable");
        const queued = this.faults.queuedPost;
        const waiting = queued === "drains" ? !this.events.some((row) => row.sourceId === "exp1") : queued === "stuck";
        const status = waiting ? "PENDING" : queued === "failed" ? "FAILED" : null;
        const own =
          status === null || args.status !== status
            ? []
            : [
                {
                  kind: "POST",
                  status,
                  sourceType: "expenses",
                  sourceId: "exp1",
                  eventType: "EXPENSE_POSTED",
                  attempts: status === "FAILED" ? 10 : 0,
                  reason: RAW_OUTBOX_REASON,
                  lastError: status === "FAILED" ? RAW_OUTBOX_ERROR : undefined,
                  payload: { amountMinor: 59_000 },
                },
              ];
        // Other sources' rows; a page filled to the server cap (200) is the newest page only.
        const others = (count: number) =>
          Array.from({ length: count }, (_, index) => ({
            kind: "POST",
            status: args.status,
            sourceType: "expenses",
            sourceId: `someone-elses-${index}`,
            eventType: "EXPENSE_POSTED",
            attempts: 0,
          }));
        if (this.faults.outboxPage === "full" && args.status === "PENDING") return [...own, ...others(200 - own.length)];
        return [...own, ...others(1)];
      }
      case "accountingLedger:listAccountingEvents":
        this.calls.push(`read:${String(args.sourceId)}`);
        if (
          this.faults.queuedPost === "drains" &&
          args.sourceId === "exp1" &&
          this.calls.filter((call) => call === "read:exp1").length > TICK_AFTER_READS &&
          !this.events.some((row) => row.sourceId === "exp1")
        ) {
          this.postSeeded();
        }
        if (this.faults.sentinelAfterReadFails && args.sourceId === "exp2" && this.calls.includes("ui:click Reverse & Delete")) {
          throw new Error("ledger unavailable");
        }
        return this.events.filter((row) => row.sourceId === args.sourceId).map(({ sourceId: _source, ...row }) => ({ ...row }));
      case "accountingLedger:getJournalEntry":
        return { lines: this.journals[String(args.journalEntryId)] ?? [] };
      default:
        throw new Error(`unscripted backend call ${name}`);
    }
  }

  get reversed(): boolean {
    return this.events.some((row) => row.eventType === "JOURNAL_REVERSAL");
  }

  private reverse(): void {
    if (this.reversed) throw new ConvexError("Expense not found.");
    const index = this.events.filter((row) => row.eventType === "JOURNAL_REVERSAL").length;
    const id = `e${index + 2}`;
    const journalId = `j${index + 2}`;
    this.journals[journalId] = (this.journals.j1 ?? []).map((row) => ({
      ...row,
      debitMinor: row.creditMinor,
      creditMinor: row.debitMinor,
    }));
    const original = this.events.find((row) => row._id === "e1");
    if (original && index === 0) {
      original.status = "REVERSED";
      original.reversedByEventId = id;
    }
    this.events.push({
      sourceId: "exp1",
      _id: id,
      eventType: "JOURNAL_REVERSAL",
      status: "POSTED",
      reversalOfEventId: "e1",
      reversedByEventId: null,
      journalEntryId: journalId,
    });
  }

  /** The click on Reverse & Delete: whether the request lands is the race. */
  clickReverse(): void {
    if (this.faults.clickThrows) throw new Error("Timeout 20000ms exceeded.");
    if (this.faults.repeatClickThrows && this.calls.includes("ui:click Reverse & Delete")) {
      throw new Error("Timeout 20000ms exceeded.");
    }
    this.calls.push("ui:click Reverse & Delete");
    if (this.faults.sentinelTouched) {
      const sentinel = this.events.find((row) => row._id === "s1");
      if (sentinel) sentinel.status = "REVERSED";
    }
    if (this.faults.requestLost && this.calls.filter((c) => c === "ui:click Reverse & Delete").length === 1) return;
    if (this.faults.halfApplied && this.calls.filter((c) => c === "ui:click Reverse & Delete").length === 1) {
      const original = this.events.find((row) => row._id === "e1");
      if (original) {
        original.status = "REVERSED";
        original.reversedByEventId = "e2";
      }
      return;
    }
    this.reverse();
    if (this.faults.duplicateOnLand) {
      this.events.push({
        sourceId: "exp1",
        _id: "e9",
        eventType: "JOURNAL_REVERSAL",
        status: "POSTED",
        reversalOfEventId: "e1",
        reversedByEventId: null,
        journalEntryId: "j9",
      });
      this.journals.j9 = this.journals.j2 ?? [];
    }
    this.phase = "closed";
  }

  /**
   * Fake ordering assumption: both rows sit on one page of one ascending list (target created first), so
   * the sentinel being shown is what the handler takes as "the list has loaded"; the real list's load order
   * is documented at `readRowListing` and is not exercised here. The sentinel is the newest row, always drawn.
   * Among many rows the expense's own link draws it only while it is not reversed, so a stale row has no room there
   * until the list is narrowed.
   */
  rowListed(id: "exp1" | "exp2"): boolean {
    if (this.faults.rowMissing) return false;
    if (this.faults.listNeverLoads && this.reloads > 0) return false;
    if (id === "exp2") return true;
    if (this.faults.repeatUnreachable && this.reloads > 0 && !this.reversed) return false;
    if (this.others() > 0 && (this.reversed || !this.url.endsWith("?highlightId=exp1"))) return false;
    return !this.reversed || this.faults.staleRow === true;
  }

  /** Other expenses' rows that are drawn beside the mission's own two. */
  private others(): number {
    const { crowded, searchIgnored } = this.faults;
    const isCrowded = searchIgnored || crowded === "from the start" || (crowded === "after the reload" && this.reloads > 0);
    const isNarrowed = !searchIgnored && this.search !== "" && this.created.every((title) => title.includes(this.search));
    return isCrowded && !isNarrowed ? 50 : 0;
  }

  rowsDrawn(): number {
    return (["exp1", "exp2"] as const).filter((id) => this.rowListed(id)).length + this.others();
  }
}
