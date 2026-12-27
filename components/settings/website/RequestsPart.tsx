"use client";
import { useQuery } from "convex/react";
import Link from "next/link";
import { Toggle } from "@/components/notifications/Toggle";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { PartFrame, PartGroup } from "./PartFrame";
import { websiteFormsFor, switchLabel, type FormName, type Part } from "./siteFacts";
import type { SiteEdits } from "./useSite";

type Props = Readonly<{ orgId: Id<"organizations">; site: SiteEdits }>;

/** Who gets each kind of request. These rules are read when a request comes, so they do not wait for publishing. */
export function RequestsPart({ orgId, site, onGo }: Props & Readonly<{ onGo: (part: Part | null) => void }>) {
  const { t } = useLanguage();
  return (
    <PartFrame site={site} part="requests" note={t("SiteAtOnce")} onGo={onGo}>
      <p>{t("SiteRequestsNote")}</p>
      <LoadBoundary failed={t("SiteRequestsFailed")}>
        <Rules orgId={orgId} site={site} />
      </LoadBoundary>
    </PartFrame>
  );
}

function Rules({ orgId, site }: Props) {
  const { t } = useLanguage();
  const orgSettings = useQuery(api.orgSettings.get, { orgId });
  const forms = websiteFormsFor(site.look.values.templateId);
  if (orgSettings === undefined)
    return (
      <div className="space-y-6">
        <p role="status" className="sr-only">
          {t("SiteLoading")}
        </p>
        {forms.map((form) => (
          <div key={form} aria-hidden className={cn(skeletonBar, "h-5 w-3/5")} />
        ))}
      </div>
    );
  const inTurn = orgSettings?.generatedLeadAutoAssignmentEnabled === true;
  const chosen = (form: FormName) => site.site.routing.some((row) => row.formType === form && "routeToUserId" in row && row.routeToUserId);
  return (
    <>
      {forms.map((form) => (
        <FormRules key={form} site={site} form={form} who={chosen(form) ? "chosen" : inTurn ? "turn" : "nobody"} />
      ))}
      {!inTurn && (
        <div className="space-y-3">
          <p>{t("SiteTurnOn")}</p>
          <Link href={`/${orgId}/settings/integrations`} className={cn(outlineButton, "w-fit")}>
            {t("SiteTurnOpen")}
          </Link>
        </div>
      )}
    </>
  );
}

const WHO = { chosen: "SiteWhoChosen", turn: "SiteWhoTurn", nobody: "SiteWhoNobody" } as const;

function FormRules({ site, form, who }: Readonly<{ site: SiteEdits; form: FormName; who: keyof typeof WHO }>) {
  const { t } = useLanguage();
  const rule = site.rules.values[form];
  return (
    <PartGroup title={t(switchLabel(form))}>
      <p className="pt-3">{t(WHO[who])}</p>
      {!site.switches.values[form].enabled && <p className="text-(--show-amber-text)">{t("SiteFormOff")}</p>}
      <Toggle
        label={t("SiteTask")}
        note={t(who === "nobody" ? "SiteTaskNobody" : "SiteTaskFor")}
        on={rule.createTask}
        onChange={(createTask) => site.rules.change(form, { ...rule, createTask })}
      />
    </PartGroup>
  );
}
