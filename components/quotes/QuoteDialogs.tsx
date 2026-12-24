"use client";
import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useConvex, useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { outlineButton } from "@/components/page-kit/styles";
import { applicationDealHref } from "@/components/sales/wizard/steps/OpenCashDealAction";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatExactMinorAmount, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { buildWhatsAppDeepLink } from "@/lib/whatsappDeepLink";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { PrintButton, type RowContext } from "./QuoteRow";
import { titleOf, type OpenQuote } from "./quoteWords";

/** Each holds the quote as it was when the dialog opened, so a list that moves on does not change the question. */
export type QuoteDialog = { kind: "send" | "yes" | "no" | "close" | "start" | "deal"; quote: OpenQuote };

type Props = Readonly<{
  orgId: Id<"organizations">;
  quote: OpenQuote;
  context: Pick<RowContext, "wording" | "access" | "named" | "print" | "printing">;
  onClose: () => void;
}>;

/** What the server refused, in its own words, inside the dialog that asked. */
export function Refusal({ children }: Readonly<{ children: string | null }>) {
  return (
    <p role="alert" className={cn("font-bold text-(--show-accent-text) sm:col-span-2", !children && "sr-only")}>
      {children && <bdi>{children}</bdi>}
    </p>
  );
}

/** Thrown, in words for the screen, when what the dialog asked about is no longer so. */
export class Moved extends Error {}

/** Whether the quote is still where the row that opened the dialog showed it. */
function unmoved(step: OpenQuote["step"], now: Pick<FunctionReturnType<typeof api.quotes.get>, "status" | "supersededAt">) {
  if (now.supersededAt !== undefined) return false;
  if (step === "SEND") return now.status === "DRAFT";
  if (step === "CUSTOMER_ANSWER") return now.status === "SHARED";
  if (step === "CLOSE" || step === "CONFIRM_DEPOSIT") return now.status !== "EXPIRED";
  return now.status === "ACCEPTED";
}

/**
 * Reads the quote again just before it is answered, so a colleague's answer is not written over.
 * A quote stays accepted when its application is opened; only its row on the open list shows that.
 */
function useUnmoved({ orgId, quote, context }: Pick<Props, "orgId" | "quote" | "context">) {
  const convex = useConvex();
  return async () => {
    const now = await convex.query(api.quotes.get, { orgId, quoteId: quote.quoteId });
    // Two calls, not a spread: the contract check reads each call's arguments.
    const open = context.named
      ? await convex.query(api.quoteBoard.open, { orgId })
      : await convex.query(api.quoteBoard.open, { orgId, mine: true });
    const row = open.rows.find((one) => one.quoteId === quote.quoteId);
    if (!unmoved(quote.step, now) || row?.step !== quote.step) throw new Moved(context.wording.t("QuoMoved"));
  };
}

/** Runs one write; its refusal stays on screen and the dialog stays open. */
export function useAnswer(t: Wording["t"]) {
  const [refusal, setRefusal] = useState<string | null>(null);
  const attempt = async (write: () => Promise<unknown>) => {
    setRefusal(null);
    try {
      await write();
      return true;
    } catch (error) {
      setRefusal(error instanceof Moved ? error.message : getLocalizedErrorMessage(error, t));
      return false;
    }
  };
  return { refusal, attempt };
}

const About = ({ quote, t }: { quote: OpenQuote; t: Wording["t"] }) => (
  <p className="font-bold">
    <bdi>{titleOf(quote, t)}</bdi>
    {quote.vehicle && quote.customerName && (
      <>
        {" · "}
        <bdi>{quote.customerName}</bdi>
      </>
    )}
  </p>
);

const ANSWERS = {
  yes: { status: "ACCEPTED", title: "QuoYesTitle", note: "QuoYesNote", ok: "QuoYesOk", said: "QuoSaidYes" },
  no: { status: "EXPIRED", title: "QuoNoTitle", note: "QuoNoNote", ok: "QuoNoOk", said: "QuoSaidClosed" },
  close: { status: "EXPIRED", title: "QuoCloseTitle", note: "QuoCloseNote", ok: "QuoNoOk", said: "QuoSaidClosed" },
} as const;

function AnswerDialog({ kind, orgId, quote, context, onClose }: Props & { kind: keyof typeof ANSWERS }) {
  const { t } = context.wording;
  const update = useMutation(api.quotes.updateQuoteStatus);
  const { refusal, attempt } = useAnswer(t);
  const { status, title, note, ok, said } = ANSWERS[kind];
  const checkUnmoved = useUnmoved({ orgId, quote, context });
  return (
    <WorkDialog
      title={t(title)}
      about={<About quote={quote} t={t} />}
      note={t(note)}
      ok={t(ok)}
      onSubmit={() =>
        attempt(async () => {
          await checkUnmoved();
          await update({ orgId, quoteId: quote.quoteId, status });
          toast.success(t(said));
        })
      }
      onClose={onClose}
    >
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

type Customer = FunctionReturnType<typeof api.customers.get>;

/** The message to the customer, ready in WhatsApp. The file is attached by hand: a link cannot carry it. */
function WhatsApp({ orgId, quote, t }: { orgId: Id<"organizations">; quote: OpenQuote; t: Wording["t"] }) {
  const { customerId } = quote;
  const queries = useMemo(
    (): RequestForQueries => (customerId ? { customer: { query: api.customers.get, args: { orgId, customerId } } } : {}),
    [orgId, customerId],
  );
  const customer: Customer | Error | undefined = useQueries(queries).customer;
  if (customer instanceof Error) return <p role="alert">{t("QuoPhoneFailed")}</p>;
  if (customerId && customer === undefined) return <p role="status">{t("QuoPhoneLoading")}</p>;
  const phone = customer?.whatsapp || customer?.phone || "";
  const name = customer?.firstName ?? "";
  const text = quote.vehicle
    ? interpolate(t("QuoWhatsAppText"), { name, car: quote.vehicle })
    : interpolate(t("QuoWhatsAppPlain"), { name });
  const href = buildWhatsAppDeepLink(phone, text);
  if (!href) return <p>{t("QuoPhoneNone")}</p>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={outlineButton}>
      {t("QuoWhatsApp")}
    </a>
  );
}

function SendDialog({ orgId, quote, context, onClose }: Props) {
  const { t } = context.wording;
  const update = useMutation(api.quotes.updateQuoteStatus);
  const { refusal, attempt } = useAnswer(t);
  const file = context.access.vehicles && quote.customerId !== undefined;
  const checkUnmoved = useUnmoved({ orgId, quote, context });
  const first = quote.step === "SEND";
  const tools = (
    <div className="flex flex-wrap items-center gap-2.5 sm:col-span-2">
      {file && <PrintButton quote={quote} context={context} />}
      <WhatsApp orgId={orgId} quote={quote} t={t} />
    </div>
  );
  return (
    <WorkDialog
      title={t("QuoSendTitle")}
      about={<About quote={quote} t={t} />}
      note={t(file ? "QuoSendNote" : "QuoSendNoteNoFile")}
      ok={t("QuoSendOk")}
      // Sent once already: nothing about the quote changes when it is sent again.
      onSubmit={
        first
          ? () =>
              attempt(async () => {
                await checkUnmoved();
                await update({ orgId, quoteId: quote.quoteId, status: "SHARED" });
                toast.success(t("QuoSaidSent"));
              })
          : undefined
      }
      onClose={onClose}
    >
      {tools}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

function DealDialog({ orgId, quote, context, onClose }: Props) {
  const { t } = context.wording;
  const router = useRouter();
  const create = useMutation(api.applications.createFromQuote);
  const { refusal, attempt } = useAnswer(t);
  return (
    <WorkDialog
      title={t("QuoDealTitle")}
      about={<About quote={quote} t={t} />}
      note={t("QuoDealNote")}
      ok={t("QuoDoMAKE_DEAL")}
      onSubmit={() =>
        attempt(async () => {
          const application = await create({ orgId, quoteId: quote.quoteId });
          toast.success(t("QuoSaidDeal"));
          router.push(applicationDealHref(orgId, application));
        })
      }
      onClose={onClose}
    >
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

type Quotation = FunctionReturnType<typeof api.financingEconomics.previewCreationQuotation>;

/** The server's answers that mean there is no figure to record; any other means it could not be calculated. */
const NO_FIGURE: ReadonlySet<string> = new Set(["NOT_AUTHORIZED", "NOT_CONFIGURED_COMPANY", "NO_TARGET_RECORDED"]);

/**
 * The figure recorded with the application is shown before it is agreed to. While the server's answer is
 * not here there is no button. A figure it could not calculate does not stop the application, as in the
 * sales wizard, but the dialog says that this is why there is none.
 */
function StartDialog({ orgId, quote, context, onClose }: Props) {
  const { t, locale } = context.wording;
  const router = useRouter();
  const create = useMutation(api.applications.createFromQuote);
  const { refusal, attempt } = useAnswer(t);
  const { quoteId } = quote;
  const queries = useMemo(
    (): RequestForQueries => ({ quotation: { query: api.financingEconomics.previewCreationQuotation, args: { orgId, quoteId } } }),
    [orgId, quoteId],
  );
  const quotation: Quotation | Error | undefined = useQueries(queries).quotation;
  const read = quotation instanceof Error ? undefined : quotation;
  const amount = read?.available ? formatExactMinorAmount(read.submittedQuotationMinor, read.currency) : null;
  // A dash stands for a figure that cannot be written out, and that cannot be agreed to either.
  const known = read !== undefined && amount !== "—";

  let figure: ReactNode;
  if (quotation === undefined) figure = <p role="status">{t("QuoStartFigureLoading")}</p>;
  else if (!known) figure = <p role="alert" className="font-bold">{t("QuoStartFigureFailed")}</p>;
  else if (!read.available) figure = <p>{t(NO_FIGURE.has(read.reason) ? "QuoStartNoFigure" : "QuoStartNotCalculated")}</p>;
  else
    figure = (
      <p>
        {t("QuoStartFigure")}:{" "}
        <b>
          <bdi>
            {amount} {moneyDisplayLabel(read.currency, locale)}
          </bdi>
        </b>
        <span className="block text-sm text-muted-foreground">{t("QuoStartFigureNote")}</span>
      </p>
    );
  return (
    <WorkDialog
      title={t("QuoStartTitle")}
      about={<About quote={quote} t={t} />}
      note={t("QuoStartNote")}
      ok={t("QuoDoSTART_APPLICATION")}
      onSubmit={
        known
          ? () =>
              attempt(async () => {
                const application = await create({
                  orgId,
                  quoteId,
                  confirmedCalculatedQuotationMinor: read.available ? read.submittedQuotationMinor : undefined,
                });
                toast.success(t("QuoSaidStarted"));
                router.push(applicationDealHref(orgId, application));
              })
          : undefined
      }
      onClose={onClose}
    >
      <div className="sm:col-span-2">{figure}</div>
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

export function QuoteDialogs({ dialog, ...rest }: Omit<Props, "quote"> & { dialog: QuoteDialog }) {
  const props = { ...rest, quote: dialog.quote };
  switch (dialog.kind) {
    case "send":
      return <SendDialog {...props} />;
    case "start":
      return <StartDialog {...props} />;
    case "deal":
      return <DealDialog {...props} />;
    default:
      return <AnswerDialog kind={dialog.kind} {...props} />;
  }
}
