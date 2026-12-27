"use client";
import { type ReactNode, useId, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronRight, Search } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { PersonShape } from "@/components/page-kit/CarShape";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { quietLink } from "@/components/tasks/TaskBoard";
import { cn } from "@/lib/utils";
import { CustomerCreateForm } from "../components/CustomerCreateForm";
import { FieldError, fieldControl } from "../components/NumberField";
import { StepFooter } from "../components/WizardFrame";

type Customer = Doc<"customers">;
const fullName = (customer: Customer) => `${customer.firstName} ${customer.lastName}`;

/** The server searches: filtering a loaded page here would hide everyone outside it. */
function CustomerSearch({ onSelect, onCreate }: Readonly<{
  onSelect: (customer: Customer) => void;
  onCreate: () => void;
}>) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const [search, setSearch] = useState("");
  const asked = search.trim();
  const reads = useMemo(
    (): RequestForQueries => activeOrgId && asked
      ? { read: { query: api.customers.search, args: { orgId: activeOrgId, search: asked } } }
      : {},
    [activeOrgId, asked],
  );
  const answer = useQueries(reads).read as FunctionReturnType<typeof api.customers.search> | Error | undefined;
  const found = answer instanceof Error ? undefined : answer;
  return (
    <div>
      <div className="relative">
        <Search aria-hidden className="absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t("CustomerSearchPlaceholder")}
          placeholder={t("CustomerSearchPlaceholder")}
          className={cn(fieldControl, "ps-10")}
        />
      </div>
      {asked && (
        <div className="mt-3 border-b">
          {answer instanceof Error && <p role="alert" className="border-t py-4 text-destructive">{t("WizCustomerSearchFailed")}</p>}
          {answer === undefined && (
            <p role="status" className="border-t py-4 text-muted-foreground">
              {t("Loading")}
            </p>
          )}
          {found?.length === 0 && (
            <p role="status" className="border-t py-4 text-muted-foreground">
              {t("NoCustomersFoundWizard")}
            </p>
          )}
          {(found ?? []).map((customer) => (
            <button
              key={customer._id}
              type="button"
              onClick={() => onSelect(customer)}
              className="flex min-h-14 w-full items-center gap-3 border-t py-3 text-start hover:bg-(--show-panel) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--show-accent-text)"
            >
              <span className="min-w-0 grow">
                <span className="block font-bold"><bdi>{fullName(customer)}</bdi></span>
                <span className="block break-words text-[0.9375rem] text-muted-foreground">
                  <bdi>{[customer.phone, customer.nationalId, customer.email].filter(Boolean).join(" · ")}</bdi>
                </span>
              </span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
            </button>
          ))}
        </div>
      )}
      <button type="button" onClick={onCreate} className={cn(quietLink, "mt-2")}>
        {t("CreateNewCustomerBtn")}
      </button>
    </div>
  );
}

/** Step 3: who the quote is for, and the name printed on it. */
export function CustomerStep({ approvals, approvalBlocked, customer, pending, unavailable, recipientName, onSelect, onRecipient, onNext, onBack }: Readonly<{
  approvals?: ReactNode;
  approvalBlocked?: boolean;
  customer: Customer | null;
  /** The customer on the sale is still being read. */
  pending: boolean;
  /** The customer on the sale could not be read, or is gone. */
  unavailable: boolean;
  recipientName: string;
  onSelect: (customer: Customer | null) => void;
  onRecipient: (name: string) => void;
  onNext: () => void;
  onBack: () => void;
}>) {
  const { t } = useLanguage();
  const recipientId = useId();
  const [creating, setCreating] = useState(false);
  const [attempted, setAttempted] = useState(false);

  let who;
  if (pending)
    who = (
      <p aria-busy="true" className="text-muted-foreground">
        {t("Loading")}
      </p>
    );
  else if (creating)
    who = (
      <CustomerCreateForm
        onCancel={() => setCreating(false)}
        onCreated={(created) => {
          onSelect(created);
          setCreating(false);
        }}
      />
    );
  else if (customer)
    who = (
      <div data-testid="chosen-customer" className={cn(panel, "flex flex-wrap items-center gap-4 p-4 @min-[640px]:p-5")}>
        <PersonShape tone="accent" />
        <div className="min-w-0 grow basis-40">
          <p className="text-lg font-extrabold leading-snug @min-[640px]:text-xl">
            <bdi>{fullName(customer)}</bdi>
          </p>
          <p className="break-words text-[0.9375rem] text-muted-foreground">
            <bdi>{[customer.phone, customer.nationalId].filter(Boolean).join(" · ")}</bdi>
          </p>
        </div>
        <button
          type="button"
          onClick={() => onSelect(null)}
          aria-label={`${t("WizChangeCustomer")}: ${fullName(customer)}`}
          className={cn(outlineButton, "w-full @min-[640px]:w-auto")}
        >
          {t("WizChangeCustomer")}
        </button>
      </div>
    );
  else who = <CustomerSearch onSelect={onSelect} onCreate={() => setCreating(true)} />;

  return (
    <>
      <div className="space-y-7">
        {unavailable && (
          <p role="alert" className="font-bold text-(--show-amber-text)">
            {t("WizardCustomerUnavailable")}
          </p>
        )}
        <div>
          {who}
          {attempted && !customer && !pending && <FieldError>{t("WizCustomerMissing")}</FieldError>}
        </div>
        {customer && !creating && (
          <div>
            <label htmlFor={recipientId} className="mb-1.5 block font-bold">
              {t("QuoteTo")}
            </label>
            <input
              id={recipientId}
              type="text"
              dir="auto"
              value={recipientName}
              placeholder={fullName(customer)}
              onChange={(event) => onRecipient(event.target.value)}
              className={fieldControl}
            />
          </div>
        )}
      </div>
      {approvals && <div className="space-y-4 empty:hidden [&:not(:empty)]:mt-6">{approvals}</div>}
      <StepFooter
        onBack={onBack}
        back={t("Back")}
        // While a new customer is being written, its own button is the main one.
        onNext={creating ? undefined : () => (customer ? onNext() : setAttempted(true))}
        next={t("WizContinue")}
        disabled={pending || approvalBlocked}
      />
    </>
  );
}
