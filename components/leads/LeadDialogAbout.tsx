"use client";
import { counted } from "@/components/dashboard/showroom/wording";
import { isolated, type Lead } from "./leadView";
import type { LeadPage } from "./useLeadReads";

/** Past this many, the rest of the names become a number. */
const NAMED = 6;

export function namesOf(leads: readonly Lead[], { said }: LeadPage) {
  const names = leads.slice(0, NAMED).map((lead) => isolated(lead.name || said.t("UnknownCustomer")));
  const more = leads.length > NAMED ? ` ${counted(said, "ProspectAndMore", leads.length - NAMED)}` : "";
  return names.join(said.locale === "ar" ? "، " : ", ") + more;
}

/** Who a dialog is about: one person and their car, or several names. */
export function Who({ leads, page }: Readonly<{ leads: readonly Lead[]; page: LeadPage }>) {
  const { said } = page;
  const [first] = leads;
  if (leads.length === 1)
    return (
      <>
        {/* The line follows the page; only the name inside it follows its own letters. */}
        <b className="block"><bdi>{first.name || said.t("UnknownCustomer")}</bdi></b>
        {first.car && <span className="block text-sm text-muted-foreground"><bdi>{first.car.name}</bdi></span>}
      </>
    );
  return (
    <>
      <b className="block">{counted(said, "ProspectPeople", leads.length)}</b>
      <span className="text-sm text-muted-foreground">{namesOf(leads, page)}</span>
    </>
  );
}
