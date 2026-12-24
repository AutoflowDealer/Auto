"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { chatNumber, nameOf, type Customer } from "@/components/customers/customerView";
import type { Going } from "@/components/customers/RemoveCustomerDialog";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { useNow, type LotSaid } from "@/components/vehicles/list/useLotReads";
import { ready } from "@/components/vehicles/page/carPage";
import { useCarSettings } from "@/components/vehicles/page/useCarSettings";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { interpolate } from "@/lib/i18n/interpolate";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { cn } from "@/lib/utils";
import { buildWhatsAppDeepLink } from "@/lib/whatsappDeepLink";
import { CustomerBones } from "./CustomerBones";
import { CustomerFigures } from "./CustomerFigures";
import { CustomerPageDialogs, type OpenedWindow } from "./CustomerPageDialogs";
import { CustomerPageNow } from "./CustomerPageNow";
import { pageAccess, type CustomerPageProps, type PageAccess } from "./customerPageView";
import { DealsRow } from "./DealsRow";
import { HistoryRow } from "./HistoryRow";
import { MoneyRow } from "./MoneyRow";
import { AskedRow, ContactRow, GuarantorRow, WorkRow } from "./PersonRows";
import { QuotesRow } from "./QuotesRow";
import { useCustomerParts, useCustomerRead } from "./useCustomerReads";

type Shared = Readonly<{ orgId: Id<"organizations">; access: PageAccess; said: LotSaid }>;

function Back({ orgId }: Readonly<{ orgId: string }>) {
  const { t, locale } = useLanguage();
  return (
    <Link
      href={`/${orgId}/customers`}
      className="-my-2 inline-flex min-h-11 items-center gap-2 rounded-lg font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
    >
      <span aria-hidden>{locale === "ar" ? "→" : "←"}</span>
      {t("OneFolkBack")}
    </Link>
  );
}

/** One answer for a wrong address, a removed customer and one of another dealership: which it was is nobody's to learn. */
function NotFound({ orgId }: Readonly<{ orgId: string }>) {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <PageHead title={t("OneFolkNotFound")} note={t("OneFolkNotFoundNote")} />
      <Link href={`/${orgId}/customers`} className={mainButton}>
        {t("OneFolkAll")}
      </Link>
    </PageFrame>
  );
}

function Failure({ orgId, onRetry }: Readonly<{ orgId: string; onRetry: () => void }>) {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <Back orgId={orgId} />
      <PageHead title={t("OneFolkName")} />
      <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
        <p className="text-lg font-bold">{t("OneFolkFailed")}</p>
        <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>
          {t("WorkRetry")}
        </button>
      </div>
    </PageFrame>
  );
}

/** The ways to reach them, each only when its number or address is known. */
function Reach({ said: { t }, customer }: Pick<CustomerPageProps, "said" | "customer">) {
  const chat = buildWhatsAppDeepLink(chatNumber(customer), interpolate(t("CustomerWhatsAppGreeting"), { name: customer.firstName }));
  const link = cn(outlineButton, "px-4");
  if (!customer.phone && !chat && !customer.email) return null;
  return (
    <div className="flex flex-wrap gap-2.5">
      {customer.phone && (
        <a href={`tel:${customer.phone}`} className={link}>
          {t("OneFolkCall")}
        </a>
      )}
      {chat && (
        <a href={chat} target="_blank" rel="noopener noreferrer" className={link}>
          {t("OneFolkChat")}
        </a>
      )}
      {customer.email && (
        <a href={`mailto:${customer.email}`} className={link}>
          {t("OneFolkMail")}
        </a>
      )}
    </div>
  );
}

/** What can be started or changed for this customer, whatever the top of the page says is needed. */
function Changes({ orgId, access, said: { t }, customer, open }: CustomerPageProps) {
  const style = cn(outlineButton, "px-4");
  if (!access.edit && !access.addQuote && !access.addLead && !access.remove) return null;
  return (
    <div className="flex flex-wrap gap-2.5">
      {access.edit && (
        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "edit" })} className={style}>
          {t("OneFolkEdit")}
        </button>
      )}
      {access.addQuote && (
        <Link prefetch={false} href={`/${orgId}/sales?customerId=${customer._id}`} className={style}>
          {t("OneFolkQuote")}
        </Link>
      )}
      {access.addLead && (
        <Link prefetch={false} href={`/${orgId}/leads?customerId=${customer._id}`} className={style}>
          {t("OneFolkLead")}
        </Link>
      )}
      {access.remove && (
        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "remove" })} className={style}>
          {t("OneFolkRemove")}
        </button>
      )}
    </div>
  );
}

function Folk(props: CustomerPageProps) {
  const { orgId, said, customer } = props;
  const { t } = said;
  const [moneyAsked, setMoneyAsked] = useState(0);
  return (
    <PageFrame className="space-y-7">
      <div className="space-y-3">
        <Back orgId={orgId} />
        <PageHead
          name={t("OneFolkName")}
          title={<bdi>{nameOf(customer) || t("UnknownCustomer")}</bdi>}
          note={customer.phone ? <bdi dir="ltr">{customer.phone}</bdi> : t("OneFolkNoPhone")}
          action={<Reach said={said} customer={customer} />}
        />
      </div>
      <CustomerPageNow {...props} showDeposits={() => setMoneyAsked((count) => count + 1)} />
      <CustomerFigures {...props} />
      <section aria-label={t("OneFolkRows")}>
        <ClosedRows>
          <DealsRow {...props} />
          <MoneyRow {...props} asked={moneyAsked} />
          <QuotesRow {...props} />
          <AskedRow {...props} />
          <WorkRow {...props} />
          <GuarantorRow {...props} />
          <ContactRow {...props} />
          <HistoryRow {...props} />
        </ClosedRows>
      </section>
      <Changes {...props} />
    </PageFrame>
  );
}

/** A customer who was found. The windows are kept here, so another try at a failed read does not empty them. */
function FoundCustomer({ failed, going, ...shared }: Shared & Readonly<{
  customer: Customer;
  /** Set when the customer was read before and the latest read failed. */
  failed: (() => void) | null;
  going: (state: Going) => void;
}>) {
  const { orgId, access, customer } = shared;
  const parts = useCustomerParts(orgId, customer._id, access);
  const [opened, setOpened] = useState<OpenedWindow>(null);
  // Someone who may not read the settings still gets the currency with the facts.
  const said = { ...shared.said, currency: shared.said.currency || (ready(parts.facts)?.currency ?? "") };
  return (
    <>
      {failed ? (
        <Failure orgId={orgId} onRetry={failed} />
      ) : (
        <Folk {...shared} said={said} parts={parts} open={(window) => setOpened({ window, customer })} />
      )}
      <CustomerPageDialogs orgId={orgId} access={access} said={said} parts={parts} opened={opened} setOpened={setOpened} going={going} />
    </>
  );
}

function CustomerOfLink({ linkValue, ...shared }: Shared & Readonly<{ linkValue: string }>) {
  const { orgId } = shared;
  const router = useRouter();
  const read = useCustomerRead(orgId, linkValue);
  const [held, setHeld] = useState<Customer | null>(null);
  const [leaving, setLeaving] = useState(false);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // Set while rendering, as React documents for what follows from an earlier render.
  if (read.state === "ready" && read.data !== held) setHeld(read.data);
  if (read.state === "gone" && held !== null) setHeld(null);

  if (read.state === "gone") return leaving ? <CustomerBones /> : <NotFound orgId={orgId} />;
  const customer = read.state === "ready" ? read.data : held;
  if (!customer) return read.state === "failed" ? <Failure orgId={orgId} onRetry={read.retry} /> : <CustomerBones />;
  return (
    <FoundCustomer
      {...shared}
      customer={customer}
      failed={read.state === "failed" ? read.retry : null}
      going={(state) => {
        // The answer may come once another page is open, and nobody asked to leave that one.
        if (!here.current) return;
        setLeaving(state !== "stayed");
        if (state === "gone") router.push(`/${orgId}/customers`);
      }}
    />
  );
}

/** One customer: what is needed now, what they owe and hold with us, and everything known about them. */
export function CustomerPage({ linkValue }: Readonly<{ linkValue: string }>) {
  const { activeOrgId } = useOrg();
  const { membership, hasPermission } = usePermissions();
  const { t, locale } = useLanguage();
  const settings = useCarSettings();
  const now = useNow();
  if (!activeOrgId || !membership || settings === undefined) return <CustomerBones />;
  return (
    <CustomerOfLink
      key={`${activeOrgId}/${linkValue}`}
      orgId={activeOrgId}
      linkValue={linkValue}
      access={pageAccess((permission) => hasPermission(permission))}
      // Without the settings the currency is not known, and an amount is then shown without one.
      said={{ t, locale, now, timeZone: resolveOrgTimeZone(settings?.timezone), currency: settings ? settings.currency || "JOD" : "" }}
    />
  );
}
