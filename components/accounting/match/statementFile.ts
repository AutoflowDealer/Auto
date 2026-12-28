/** Reads the lines out of a bank's file, once a person has said which column is which. */
import type { SpreadsheetCell, SpreadsheetRows } from "@/lib/spreadsheet";
import type { StatementLine } from "./useMatchReads";

export type Columns = Readonly<{ headings: boolean; date: number; text: number; amount: number }>;
export type FileLine = { statementDate: number; description: string; amountMinor: number };
/** `unread` lines are left out. `blank` ones have an empty amount cell and are among the lines, as zero. */
export type FileRead = Readonly<{ lines: readonly FileLine[]; unread: number; blank: number }>;

/** Most banks put the date first, then what it was, then the amount. */
export const USUAL_COLUMNS: Columns = { headings: true, date: 0, text: 1, amount: 2 };

function text(cell: SpreadsheetCell | undefined): string {
  if (cell === null || cell === undefined) return "";
  return cell instanceof Date ? cell.toISOString() : String(cell);
}

function day(cell: SpreadsheetCell | undefined): number | null {
  const at = (cell instanceof Date ? cell : new Date(text(cell))).getTime();
  return Number.isNaN(at) ? null : at;
}

/** An empty cell is read as zero, and a row that ends before the column has none. */
function amount(cell: SpreadsheetCell | undefined): number | null {
  if (cell === undefined) return null;
  const value = typeof cell === "number" ? cell : Number(typedAmount(cell));
  return Number.isFinite(value) ? value : null;
}
const typedAmount = (cell: SpreadsheetCell) => text(cell).replace(/[,\s]/g, "");

/** `factor` is how many of the currency's smallest unit make one. A line without a day or an amount is counted, not guessed. */
export function readLines(rows: SpreadsheetRows, columns: Columns, factor: number): FileRead {
  const own = columns.headings ? rows.slice(1) : rows;
  let blank = 0;
  const lines = own.flatMap((row) => {
    const cell = row[columns.amount];
    const statementDate = day(row[columns.date]);
    const value = amount(cell);
    if (statementDate === null || value === null) return [];
    if (typedAmount(cell) === "") blank += 1;
    return [{ statementDate, description: text(row[columns.text]), amountMinor: Math.round(value * factor) }];
  });
  return { lines, unread: own.length - lines.length, blank };
}

/** How many columns can be chosen from: some files have a short first row. */
export const columnCount = (rows: SpreadsheetRows) => rows.reduce((most, row) => Math.max(most, row.length), 0);

const mark = ({ statementDate, description, amountMinor }: FileLine) => JSON.stringify([statementDate, description, amountMinor]);
/** How many of the file's lines are on the statement already. Two alike in the file need two alike here. */
export function alreadyHere(lines: readonly FileLine[], here: readonly StatementLine[]): number {
  const left = new Map<string, number>();
  for (const line of here) left.set(mark(line), (left.get(mark(line)) ?? 0) + 1);
  return lines.filter((line) => {
    const count = left.get(mark(line)) ?? 0;
    left.set(mark(line), count - 1);
    return count > 0;
  }).length;
}
