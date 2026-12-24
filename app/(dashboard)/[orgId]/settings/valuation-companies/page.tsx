"use client";

import { useMutation, useQuery } from "convex/react";
import { CarShape } from "@/components/page-kit/CarShape";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { NamesPage } from "@/components/settings/NamesPage";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export default function ValuationCompaniesPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("SetValuersTitle")} failed={t("SetValuersFailed")}>
      {activeOrgId && <Companies orgId={activeOrgId} />}
    </SettingsFrame>
  );
}

function Companies({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const companies = useQuery(api.orgValuationCompanies.list, { orgId });
  const seed = useMutation(api.orgValuationCompanies.seed);
  const create = useMutation(api.orgValuationCompanies.create);
  const update = useMutation(api.orgValuationCompanies.update);
  const remove = useMutation(api.orgValuationCompanies.remove);

  return (
    <NamesPage
      rows={companies?.map(({ _id, name, isActive }) => ({ id: _id, name, isActive }))}
      words={{
        title: t("SetValuersTitle"),
        note: t("SetValuersNote"),
        add: t("SetValuerAdd"),
        addTitle: t("SetValuerAddTitle"),
        label: t("SetValuerLabel"),
        renameTitle: t("SetValuerRenameTitle"),
        renameNote: t("SetValuerRenameNote"),
        hiddenNow: t("SetValuerHiddenNow"),
        emptyTitle: t("SetValuersEmptyTitle"),
        emptyNote: t("SetValuersEmptyNote"),
        useReady: t("SetValuersUseReady"),
      }}
      changes={{
        seed: () => seed({ orgId }),
        add: (name) => create({ orgId, name }),
        rename: (companyId, name) => update({ orgId, companyId, name }),
        setActive: (companyId, isActive) => update({ orgId, companyId, isActive }),
        remove: (companyId) => remove({ orgId, companyId }),
      }}
      hideNote={() => t("SetValuerHideNote")}
      deleteNote={() => t("SetValuerDeleteNote")}
      picture={<CarShape shape="mini" tone="outline" className="w-44" />}
      // Only the settings screens, here and in the phone app, use this list: a recorded value names a finance company (vehicleValuations.companyId).
      notice={<p className="text-muted-foreground">{t("SetValuersOnlyHere")}</p>}
    />
  );
}
