"use client";

import { useMutation, useQuery } from "convex/react";
import { leadSource } from "@/components/leads/leadDisplay";
import { PersonShape } from "@/components/page-kit/CarShape";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageHead } from "@/components/page-kit/PageFrame";
import { panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { KindsOfWork } from "@/components/settings/finance/KindsOfWork";
import { NamesPage, type NameRow } from "@/components/settings/NamesPage";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

const SOURCES_ID = "lead-sources";

/** Where customers came from, and what work they do: the two lists the team picks from. */
export default function LeadSourcesPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("KindPageTitle")} failed={t("SetSourcesFailed")}>
      <PageHead title={t("KindPageTitle")} />
      {activeOrgId && (
        <>
          <LoadBoundary failed={t("SetSourcesFailed")}>
            <section aria-labelledby={SOURCES_ID} className="space-y-4">
              <Sources orgId={activeOrgId} />
            </section>
          </LoadBoundary>
          <LoadBoundary failed={t("KindFailed")}>
            <KindsOfWork orgId={activeOrgId} />
          </LoadBoundary>
        </>
      )}
    </SettingsFrame>
  );
}

function Sources({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const sources = useQuery(api.orgLeadSources.list, { orgId });
  const seed = useMutation(api.orgLeadSources.seed);
  const create = useMutation(api.orgLeadSources.create);
  const update = useMutation(api.orgLeadSources.update);
  const remove = useMutation(api.orgLeadSources.remove);
  const reorder = useMutation(api.orgLeadSources.reorder);

  // The same names the team sees when adding a lead.
  const rows = sources?.map(({ _id, label, isActive }) => ({ id: _id, name: leadSource(label, locale), isActive }));
  const shown = rows?.filter((row) => row.isActive).length ?? 0;
  /** On the web, adding a lead by hand asks for a source: with none to choose, it cannot be saved. */
  const withLastShown = (note: string, row: NameRow<Id<"orgLeadSources">>) =>
    row.isActive && shown === 1 ? `${note} ${t("SetSourceLastShown")}` : note;

  return (
    <NamesPage
      sectionId={SOURCES_ID}
      rows={rows}
      words={{
        title: t("SetSourcesTitle"),
        note: t("SetSourcesNote"),
        add: t("SetSourceAdd"),
        addTitle: t("SetSourceAddTitle"),
        label: t("SetSourceLabel"),
        addNote:t("SetSourceExample"),
        renameTitle: t("SetSourceRenameTitle"),
        renameNote: t("SetSourceRenameNote"),
        hiddenNow: t("SetSourceHiddenNow"),
        emptyTitle: t("SetSourcesEmptyTitle"),
        emptyNote: t("SetSourcesEmptyNote"),
        useReady: t("SetSourcesUseReady"),
      }}
      changes={{
        seed: () => seed({ orgId }),
        add: (label) => create({ orgId, label }),
        rename: (sourceId, label) => update({ orgId, sourceId, label }),
        setActive: (sourceId, isActive) => update({ orgId, sourceId, isActive }),
        remove: (sourceId) => remove({ orgId, sourceId }),
        reorder: (orderedIds) => reorder({ orgId, orderedIds }),
      }}
      hideNote={(row) => withLastShown(t("SetSourceHideNote"), row)}
      deleteNote={(row) =>
        // Without any row of its own, the dealership is back on the ready list.
        rows?.length === 1 ? t("SetSourceDeleteLast") : withLastShown(t("SetSourceDeleteNote"), row)
      }
      picture={
        <>
          <PersonShape tone="idle" />
          <PersonShape tone="accent" />
          <PersonShape tone="idle" />
        </>
      }
      notice={
        shown === 0 && <p className={cn(panel, "px-[18px] py-4 font-bold text-(--show-amber-text)")}>{t("SetSourcesAllHidden")}</p>
      }
    />
  );
}
