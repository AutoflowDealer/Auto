/** Uploading a bank's file: choose it, say which column is which, see how it was read, and only then save it. */
import { useId, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { counted } from "@/components/dashboard/showroom/wording";
import { ChoiceField, SelectField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { parseSpreadsheetFile, type SpreadsheetRows } from "@/lib/spreadsheet";
import { scaleForCurrency } from "../AccountingTabShared";
import { Refusal } from "../page/DateField";
import { MinorAmount } from "../page/MoneyLine";
import type { Said } from "../page/said";
import { amountOf, dayAt, nameOf, type Bank } from "./matchView";
import type { Shared } from "./MatchWindows";
import { allChosen, alreadyHere, columnCount, columnsFor, readLines, USUAL_COLUMNS, type ColumnChoice, type FileRead } from "./statementFile";

/** The file that was chosen, and how its columns are read. */
export type StatementFile = Readonly<{ name: string; rows: SpreadsheetRows; columns: ColumnChoice }>;
export const NO_FILE: StatementFile = { name: "", rows: [], columns: USUAL_COLUMNS };

/** Enough lines to see whether the columns are right. */
const PREVIEW = 8;

function FileField({ said: { t }, name, error, onChoose }: Readonly<{ said: Said; name: string; error?: string; onChoose: (file: File) => void }>) {
  const id = useId();
  return (
    <div className="min-w-0 sm:col-span-full">
      <label htmlFor={id} className="mb-1.5 block font-bold">{t("MatchFile")}</label>
      <input
        id={id}
        type="file"
        accept=".csv,.xlsx"
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onChoose(file);
        }}
        className="min-h-11 w-full min-w-0 rounded-xl border border-input bg-(--show-page) p-1.5 font-medium file:me-3 file:min-h-8 file:rounded-lg file:border-0 file:bg-(--show-panel) file:px-3 file:font-bold file:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) aria-invalid:border-(--show-accent-text)"
      />
      {/* A browser does not show the name again when the window is opened a second time. */}
      <p id={`${id}-hint`} className="mt-1 text-[0.9375rem] text-muted-foreground">
        {name ? interpolate(t("MatchFileKept"), { name: `\u2068${name}\u2069` }) : t("MatchFileHint")}
      </p>
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">{error}</p>}
    </div>
  );
}

function ColumnFields({ said: { t }, rows, columns, tried, onChange }: Readonly<{
  said: Said;
  rows: SpreadsheetRows;
  columns: ColumnChoice;
  /** The upload was asked for, so a column that is not chosen says so. */
  tried: boolean;
  onChange: (columns: ColumnChoice) => void;
}>) {
  const first = rows[0] ?? [];
  const options = Array.from({ length: columnCount(rows) }, (_, index) => {
    const number = interpolate(t("MatchColumn"), { n: index + 1 });
    const heading = columns.headings && typeof first[index] === "string" ? first[index].trim() : "";
    return [String(index), heading ? `${number} · \u2068${heading}\u2069` : number] as const;
  });
  const column = (label: string, name: "date" | "text" | "amount", need: string) => {
    const missing = columns[name] === null;
    return (
      <SelectField
        label={t(label)}
        error={tried && missing ? t(need) : undefined}
        value={missing ? "" : String(columns[name])}
        onChange={(next) => onChange({ ...columns, [name]: Number(next) })}
        options={missing ? [["", t("MatchChooseColumn")], ...options] : options}
      />
    );
  };
  return (
    <>
      <ChoiceField
        label={t("MatchHeadings")}
        value={columns.headings ? "yes" : "no"}
        onChange={(answer) => onChange({ ...columns, headings: answer === "yes" })}
        options={[["yes", t("MatchYes")], ["no", t("MatchNo")]]}
      />
      {column("MatchDateColumn", "date", "MatchNeedDate")}
      {column("MatchTextColumn", "text", "MatchNeedText")}
      {column("MatchAmountColumn", "amount", "MatchNeedAmount")}
    </>
  );
}

/** The first lines as they were read, and what will happen to all of them. */
function Preview({ said, bank, read: { lines, unread, blank }, here }: Readonly<{ said: Said; bank: Bank; read: FileRead; here: number }>) {
  const { t } = said;
  const first = lines.slice(0, PREVIEW);
  if (lines.length === 0) return <p role="alert" className="font-bold text-(--show-accent-text) sm:col-span-full">{t("MatchNoneRead")}</p>;
  return (
    <section className="min-w-0 space-y-2 sm:col-span-full">
      <h3 className="font-extrabold">{lines.length > PREVIEW ? interpolate(t("MatchPreviewFirst"), { n: PREVIEW }) : t("MatchPreview")}</h3>
      <ul className="border-t">
        {first.map((line, index) => (
          <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-4 border-b py-2 [overflow-wrap:anywhere]">
            <span className="min-w-0">
              <bdi className="block font-semibold">{nameOf(said, line)}</bdi>
              <span className="text-[0.9375rem] text-muted-foreground">{dayAt(said, line.statementDate)}</span>
            </span>
            <span className="ms-auto font-bold"><MinorAmount amount={amountOf(bank, line)} said={said} /></span>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground">{t("MatchCheckDays")}</p>
      <p className="font-semibold">{counted(said, "MatchWillAdd", lines.length)}</p>
      {unread > 0 && <p className="font-semibold text-(--show-amber-text)">{counted(said, "MatchUnreadLines", unread)}</p>}
      {blank > 0 && <p className="font-semibold text-(--show-amber-text)">{counted(said, "MatchBlankLines", blank)}</p>}
      {here > 0 && <p className="font-semibold text-(--show-amber-text)">{counted(said, "MatchSameLines", here)}</p>}
    </section>
  );
}

export function UploadStatement({ orgId, said, reads, bank, onClose, stands, file, onFile }: Shared & Readonly<{
  /** The bank of this window is still the one that is matched on. */
  stands: boolean;
  file: StatementFile;
  onFile: (file: StatementFile) => void;
}>) {
  const { t } = said;
  const upload = useMutation(api.bankReconciliation.uploadStatementLines);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const [tried, setTried] = useState(false);
  const latest = useRef<File | null>(null);
  const { rows, columns } = file;
  const known = allChosen(columns);
  const read = known && readLines(rows, known, 10 ** scaleForCurrency(bank.currency));
  const { lines } = reads;
  const here = read && lines.state === "ready" ? alreadyHere(read.lines, lines.data) : 0;

  async function choose(next: File) {
    latest.current = next;
    setMissing(null);
    setRefusal(null);
    setTried(false);
    setOpening(true);
    // The file before it must not be sent under the new one's name.
    onFile({ ...NO_FILE, columns });
    try {
      const found = await parseSpreadsheetFile(next);
      // A large file can end after a small one that was chosen later.
      if (latest.current !== next) return;
      if (found.length > 0) onFile({ name: next.name, rows: found, columns: columnsFor(found, columns) });
      else setMissing(t("MatchFileBad"));
    } catch (error) {
      console.error(error);
      if (latest.current === next) setMissing(t("MatchFileBad"));
    }
    if (latest.current === next) setOpening(false);
  }
  async function submit() {
    setRefusal(null);
    if (rows.length === 0) {
      if (!opening) setMissing((before) => before ?? t("MatchNeedFile"));
      return false;
    }
    setTried(true);
    if (!read || read.lines.length === 0) return false;
    if (!stands) {
      setRefusal(t("MatchMoved"));
      return false;
    }
    try {
      const { count } = await upload({ orgId, bankAccountId: bank.id, rows: [...read.lines] });
      toast.success(counted(said, "MatchWasUploaded", count));
    } catch (error) {
      const why = getLocalizedErrorMessage(error, t);
      // The server's own refusal added nothing. After any other failure the lines may have arrived.
      setRefusal(error instanceof ConvexError ? why : `${why} ${t("MatchUploadLost")}`);
      return false;
    }
    onFile(NO_FILE);
    return true;
  }
  return (
    <WorkDialog title={interpolate(t("MatchFileTitle"), { bank: `\u2068${bank.name}\u2069` })} ok={t("MatchUploadDo")} onSubmit={submit} onClose={onClose}>
      <FileField said={said} name={file.name} error={missing ?? undefined} onChoose={(next) => void choose(next)} />
      {opening && <p role="status" className="text-muted-foreground sm:col-span-full">{t("MatchFileOpening")}</p>}
      {rows.length > 0 && (
        <>
          <ColumnFields said={said} rows={rows} columns={columns} tried={tried} onChange={(next) => onFile({ ...file, columns: next })} />
          {read && <Preview said={said} bank={bank} read={read} here={here} />}
        </>
      )}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}
