import { useState } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { outlineButton } from "@/components/page-kit/styles";
import { NativeSelect, control } from "@/components/tasks/TaskFields";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { ExpenseRow, type RowShared } from "./ExpenseRow";
import {
  byMonth, EVERY_KIND, EVERYTHING, fits, kindWord, narrows, ordered, ORDERS, SHOWS, type Choice, type Expense, type Order,
} from "./expenseView";

/** Rows on the page at once. More come with a button, so the page never has a scroller of its own. */
const SHOWN = 50;
const LIST_ID = "spend-list";
const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";

function Tools({ rows, choice, onChoice, seesCars, said }: Readonly<{
  rows: readonly Expense[];
  choice: Choice;
  onChoice: (part: Partial<Choice>) => void;
  seesCars: boolean;
  said: RowShared["said"];
}>) {
  const { t } = said;
  const kinds = new Map(rows.map((expense) => [expense.category as string, kindWord(said, expense)]));
  // Without the cost permission the list holds no car, and "for a car" would only ever be empty.
  const shows = seesCars ? SHOWS : SHOWS.filter((show) => show === "all" || show === "unpaid");
  const select = cn(control, "rounded-full");
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2.5">
      <input
        type="search"
        aria-label={t("SpendFind")}
        placeholder={t("SpendFind")}
        // "auto" reads an empty field as left to right and puts the Arabic hint on the wrong side.
        dir={choice.typed ? "auto" : undefined}
        autoComplete="off"
        value={choice.typed}
        onChange={(event) => onChoice({ typed: event.target.value })}
        className={cn(control, "flex-[1_1_100%] text-ellipsis rounded-full px-[18px] @min-[900px]:flex-[1_1_300px]")}
      />
      <div role="group" aria-label={t("SpendShow")} className="flex flex-wrap gap-2">
        {shows.map((show) => (
          <button key={show} type="button" aria-pressed={choice.show === show} onClick={() => onChoice({ show })} className={cn(outlineButton, pressed, "px-4")}>
            {t(`SpendShow_${show}`)}
          </button>
        ))}
      </div>
      <NativeSelect
        aria-label={t("SpendKind")}
        value={choice.kind}
        onChange={(kind) => onChoice({ kind })}
        options={[[EVERY_KIND, t("SpendKindAll")], ...kinds]}
        className={select}
      />
      <NativeSelect
        aria-label={t("SpendOrder")}
        value={choice.order}
        onChange={(order) => onChoice({ order: order as Order })}
        options={ORDERS.map((order) => [order, t(`SpendOrder_${order}`)] as const)}
        className={select}
      />
    </div>
  );
}

/** Every expense that was read, as the search, the filters and the order leave it, under the month it belongs to. */
export function ExpenseList({ rows, whole, seesCars, choice, onChoice, wanted, marked, ...shared }: RowShared & Readonly<{
  rows: readonly Expense[];
  whole: boolean;
  seesCars: boolean;
  choice: Choice;
  onChoice: (choice: Choice) => void;
  /** The expense that the address names: its row is on the page however far down it stands. */
  wanted: string | null;
  marked: string | null;
}>) {
  const { said } = shared;
  const { t } = said;
  const [limit, setLimit] = useState(SHOWN);
  const kept = ordered(rows.filter((expense) => fits(expense, choice, said)), choice.order);
  const shown = kept.slice(0, Math.max(limit, kept.findIndex(({ _id }) => _id === wanted) + 1));
  const row = (expense: Expense) => <ExpenseRow key={expense._id} expense={expense} marked={expense._id === marked} {...shared} />;

  function choose(part: Partial<Choice>) {
    setLimit(SHOWN);
    onChoice({ ...choice, ...part });
  }
  return (
    <section aria-labelledby={LIST_ID}>
      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id={LIST_ID} tabIndex={-1} className="scroll-mt-24 text-[1.1875rem] font-extrabold leading-snug outline-none">
          {t("SpendListName")}
        </h2>
        <p role="status" className="text-[0.9375rem] text-muted-foreground">
          {kept.length > 0 && (whole ? counted(said, "SpendCount", kept.length) : interpolate(t("SpendCountLeast"), { n: kept.length }))}
        </p>
      </div>
      <Tools rows={rows} choice={choice} onChoice={choose} seesCars={seesCars} said={said} />
      {kept.length === 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t py-4">
          <p role="status">{t(whole ? "SpendNoMatch" : "SpendNoMatchYet")}</p>
          {narrows(choice) && (
            <button type="button" onClick={() => choose(EVERYTHING)} className={outlineButton}>
              {t("SpendClear")}
            </button>
          )}
        </div>
      )}
      {choice.order === "largest" ? (
        shown.length > 0 && <ul className="border-t">{shown.map(row)}</ul>
      ) : (
        <div className="space-y-6">
          {byMonth(shown, said).map(({ name, expenses }) => (
            <section key={name}>
              <h3 className="mb-1.5 font-bold text-muted-foreground">{name}</h3>
              <ul className="border-t">{expenses.map(row)}</ul>
            </section>
          ))}
        </div>
      )}
      {shown.length < kept.length && (
        <button type="button" onClick={() => setLimit(shown.length + SHOWN)} className={cn(outlineButton, "mt-5")}>
          {t("SpendMore")}
        </button>
      )}
    </section>
  );
}

/** Shows only what is not paid, and takes the keyboard there. */
export function showUnpaid(onChoice: (choice: Choice) => void) {
  onChoice({ ...EVERYTHING, show: "unpaid", order: "oldest" });
  document.getElementById(LIST_ID)?.focus();
}
