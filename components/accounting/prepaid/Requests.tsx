/** The corrections that wait for a decision, one card each. */
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Fact, facts, MinorAmount } from "../page/MoneyLine";
import { quietAction } from "../page/parts";
import { dayText, type Said } from "../page/said";
import { apart, dayOf } from "./prepaidView";
import type { Request } from "./usePrepaidReads";

export const costOf = ({ t }: Said, { expenseTitle }: Request) => expenseTitle || t("GeneralExpense");

/**
 * `bank` is its name: the server sends only the account's id with a request, so a request shows none. A stored request
 * always names its months, and a correction that was only sent names them when the term changed.
 */
type Correction = Readonly<{ currency: string; bank?: string; newTermMonths?: number }> &
  Pick<Request, "refundMinor" | "refundTaxMinor" | "refundPaymentMethod" | "writeOffMinor" | "reference" | "accountingDate" | "reason">;

/** Everything the server records with one correction. */
export function CorrectionFacts({ of: request, said }: Readonly<{ of: Correction; said: Said }>) {
  const { t } = said;
  const { currency, refundMinor = 0, refundTaxMinor = 0, writeOffMinor = 0 } = request;
  return (
    <dl className={facts}>
      {refundMinor > 0 && <Fact name={t("AheadCameBack")}><MinorAmount amount={{ minor: refundMinor, currency }} said={said} /></Fact>}
      {refundTaxMinor > 0 && <Fact name={t("AheadItsTax")}><MinorAmount amount={{ minor: refundTaxMinor, currency }} said={said} /></Fact>}
      {refundMinor > 0 && request.refundPaymentMethod && <Fact name={t("AheadMethod")}>{t(`PaymentMethod_${request.refundPaymentMethod}`)}</Fact>}
      {request.bank && <Fact name={t("AheadBank")}><bdi>{request.bank}</bdi></Fact>}
      {writeOffMinor > 0 && <Fact name={t("AheadWrittenOff")}><MinorAmount amount={{ minor: writeOffMinor, currency }} said={said} /></Fact>}
      {request.newTermMonths !== undefined && <Fact name={t("AheadTerm")}>{request.newTermMonths}</Fact>}
      {request.reference && <Fact name={t("AheadReference")}><bdi>{request.reference}</bdi></Fact>}
      {request.accountingDate !== undefined && <Fact name={t("AheadWhen")}>{dayText(said, request.accountingDate)}</Fact>}
      <Fact name={t("AheadWhy")}><bdi>{request.reason}</bdi></Fact>
    </dl>
  );
}

export function Requests({ requests, me, leads, said, onApprove, onRefuse }: Readonly<{
  requests: readonly Request[];
  me: string | undefined;
  /** The page's top sentence is about these, so its one filled button is here. */
  leads: boolean;
  said: Said;
  onApprove: (request: Request) => void;
  onRefuse: (request: Request) => void;
}>) {
  const { t } = said;
  if (requests.length === 0) return null;
  const first = requests.find(({ requestedBy }) => requestedBy !== me)?._id;
  return (
    <section aria-labelledby="prepaid-requests" className="space-y-3">
      <h2 id="prepaid-requests" className="text-xl font-extrabold">{t("AheadRequests")}</h2>
      <ul className="space-y-3">
        {requests.map((request) => {
          const own = request.requestedBy === me;
          const name = costOf(said, request);
          const asked = interpolate(t("AheadAsked"), {
            name: apart(request.requestedByName || "—"),
            day: dayOf(said, request.createdAt),
          });
          return (
            <li key={request._id} data-request={request._id} className={cn(panel, "space-y-4 px-[18px] py-5 [overflow-wrap:anywhere] @min-[640px]:px-8")}>
              <div>
                <h3 className="text-[1.0625rem] font-extrabold"><bdi>{name}</bdi></h3>
                <p className="text-[0.9375rem] text-muted-foreground">{own ? t("AheadOwn") : asked}</p>
              </div>
              <CorrectionFacts of={request} said={said} />
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                {!own && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={`${t("AheadApprove")}: ${apart(name)}`}
                    onClick={() => onApprove(request)}
                    className={leads && request._id === first ? mainButton : outlineButton}
                  >
                    {t("AheadApprove")}
                  </button>
                )}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-label={`${t(own ? "AheadTakeBack" : "AheadRefuse")}: ${apart(name)}`}
                  onClick={() => onRefuse(request)}
                  className={own ? outlineButton : quietAction}
                >
                  {t(own ? "AheadTakeBack" : "AheadRefuse")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
