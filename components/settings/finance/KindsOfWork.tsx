"use client";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { PersonShape } from "@/components/page-kit/CarShape";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { NamesPage, type NameRow } from "@/components/settings/NamesPage";
import { inText } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { translateCustomerStatusLabel } from "@/lib/i18n/defaultLabels";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { companiesLosing, type Company, type KindId, type Kinds } from "./companyTerms";
import { BringBackDialog } from "./StopDialogs";

/** The companies a change took a kind of work from, by the names the server answered with. */
type Lost = { updatedCompanies: string[]; deactivatedCompanies: string[] };

const SECTION_ID = "kinds-of-work";

/** What kind of work the customer does. Finance companies say which kinds they accept, by this list. */
export function KindsOfWork({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const kinds = useQuery(api.orgCustomerStatuses.list, { orgId });
  const companies = useQuery(api.finance.listCompanies, { orgId });
  const seed = useMutation(api.orgCustomerStatuses.seed);
  const create = useMutation(api.orgCustomerStatuses.create);
  const update = useMutation(api.orgCustomerStatuses.update);
  const remove = useMutation(api.orgCustomerStatuses.remove);
  const reorder = useMutation(api.orgCustomerStatuses.reorder);
  const [lost, setLost] = useState<Lost>({ updatedCompanies: [], deactivatedCompanies: [] });

  const rows = kinds?.map(({ _id, label, isActive }) => ({ id: _id, name: translateCustomerStatusLabel(label, locale), isActive }));
  const shown = rows?.filter((row) => row.isActive) ?? [];
  const named = (sentence: string, names: string[]) =>
    names.length ? interpolate(t(sentence), { names: new Intl.ListFormat(locale, { type: "conjunction" }).format(names.map(inText)) }) : "";

  /** Which companies lose it, before anything is saved. Unknown is said as unknown, never as "none". */
  function withCompanies(note: string, row: NameRow<KindId>) {
    const isLast = row.isActive && shown.length === 1 && t("KindLastShown");
    if (!companies) return [note, isLast, t("KindCompaniesUnknown")].filter(Boolean).join(" ");
    const { changed, stopped } = companiesLosing(companies, row.id);
    const others = changed.filter((company) => !stopped.includes(company));
    return [
      note,
      isLast,
      named("KindWillStop", stopped.map((company) => company.name)),
      named("KindWillLose", others.map((company) => company.name)),
      changed.length > 0 && t("KindNotPutBack"),
    ].filter(Boolean).join(" ");
  }
  function keepLost(answer: Lost | null | undefined) {
    if (!answer?.updatedCompanies?.length) return;
    const joined = (one: string[], other: string[] | undefined) => [...new Set([...one, ...(other ?? [])])];
    setLost((before) => ({
      updatedCompanies: joined(before.updatedCompanies, answer.updatedCompanies),
      deactivatedCompanies: joined(before.deactivatedCompanies, answer.deactivatedCompanies),
    }));
  }

  return (
    <section aria-labelledby={SECTION_ID} className="space-y-4">
      <LostNotice orgId={orgId} lost={lost} companies={companies} kinds={rows && shown} />
      <NamesPage
        sectionId={SECTION_ID}
        rows={rows}
        words={{
          title: t("KindTitle"),
          note: t("KindNote"),
          add: t("KindAdd"),
          addTitle: t("KindAddTitle"),
          label: t("KindLabel"),
          addNote: t("KindExample"),
          renameTitle: t("KindRenameTitle"),
          renameNote: t("KindRenameNote"),
          hiddenNow: t("KindHiddenNow"),
          emptyTitle: t("KindEmptyTitle"),
          emptyNote: t("KindEmptyNote"),
          useReady: t("SetSourcesUseReady"),
        }}
        changes={{
          seed: () => seed({ orgId }),
          add: (label) => create({ orgId, label }),
          rename: (statusId, label) => update({ orgId, statusId, label }),
          setActive: async (statusId, isActive) => keepLost(await update({ orgId, statusId, isActive })),
          remove: async (statusId) => keepLost(await remove({ orgId, statusId })),
          reorder: (orderedIds) => reorder({ orgId, orderedIds }),
        }}
        hideNote={(row) => withCompanies(t("KindHideNote"), row)}
        deleteNote={(row) => withCompanies(t("KindDeleteNote"), row)}
        picture={
          <>
            <PersonShape tone="idle" />
            <PersonShape tone="amber" />
            <PersonShape tone="idle" />
          </>
        }
        notice={
          shown.length === 0 && <p className={cn(panel, "px-[18px] py-4 font-bold text-(--show-amber-text)")}>{t("KindAllHidden")}</p>
        }
      />
    </section>
  );
}

/** What the last changes did to the companies, with a way to put it right. A company in use again leaves it. */
function LostNotice({ orgId, lost, companies, kinds }: Readonly<{
  orgId: Id<"organizations">;
  lost: Lost;
  companies: readonly Company[] | undefined;
  kinds: Kinds;
}>) {
  const { t, locale } = useLanguage();
  const [asking, setAsking] = useState<Company | null>(null);
  // The server answers with names only, and two companies can share one.
  const withName = (name: string) => companies?.filter((company) => company.name === name) ?? [];
  const isBackInUse = (named: Company[]) => named.length > 0 && named.every((company) => company.isActive);
  const stopped = lost.deactivatedCompanies.filter((name) => !isBackInUse(withName(name)));
  const others = lost.updatedCompanies.filter((name) => !lost.deactivatedCompanies.includes(name));
  const toCompanies = `/${orgId}/settings/finance`;
  return (
    <div role="status">
      {(stopped.length > 0 || others.length > 0) && (
        <div className={cn(panel, "space-y-4 px-[18px] py-5")}>
          {stopped.map((name) => {
            const [company, twin] = withName(name);
            return (
              <div key={name} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
                <p className="min-w-0 flex-[1_1_16rem] font-bold text-(--show-amber-text) [overflow-wrap:anywhere]">
                  {interpolate(t("KindStopped"), { name: inText(name) })}
                </p>
                {company && !twin ? (
                  <button type="button" onClick={() => setAsking(company)} className={outlineButton}>
                    {interpolate(t("KindDecide"), { name: inText(name) })}
                  </button>
                ) : (
                  <Link href={toCompanies} className={outlineButton}>
                    {t("KindToCompanies")}
                  </Link>
                )}
              </div>
            );
          })}
          {others.length > 0 && (
            <p>
              {interpolate(t("KindLost"), { names: new Intl.ListFormat(locale, { type: "conjunction" }).format(others.map(inText)) })}{" "}
              <Link href={toCompanies} className="font-bold underline underline-offset-4">
                {t("KindToCompanies")}
              </Link>
            </p>
          )}
        </div>
      )}
      {asking && (
        <BringBackDialog
          company={companies?.find((company) => company._id === asking._id) ?? asking}
          orgId={orgId}
          kinds={kinds}
          onClose={() => setAsking(null)}
        />
      )}
    </div>
  );
}
