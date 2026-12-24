"use client";
import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { CarShape } from "@/components/page-kit/CarShape";
import { PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { EmptyList, ListBones, SettingsList } from "@/components/settings/SettingsList";
import { inText } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { BranchDialog } from "./BranchDialog";
import { BranchRow } from "./BranchRow";
import { isManagerGone, sentOf, wholeRecord, type Branch } from "./branchRecord";
import { usePlan } from "./useBranchReads";

/** What `branches.migrateToDefaultBranch` calls the branch it makes. */
const FIRST_BRANCH_NAME = "Main Showroom";

type Asking = { what: "add" | "start" } | { what: "edit" | "close"; id: Id<"branches"> };

/** The branches: see, add, change, close and open again. It sits in a <SettingsFrame>. */
export function Branches({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const stored = useQuery(api.branches.list, { orgId });
  const plan = usePlan(orgId);
  const change = useBranchChange(orgId);
  const [asking, setAsking] = useState<Asking | null>(null);

  // Until the plan has answered, neither a button nor its absence would be the truth.
  const branches = plan.state === "loading" ? undefined : stored;
  const details = plan.state === "ready" ? plan.data.planDetails : null;
  // Not known is not a no: the server decides then, and the page says so.
  const canChange = details?.gates.multiBranch !== false;
  const isEmpty = branches?.length === 0;
  const addButton = (look: string) => (
    <button type="button" onClick={() => setAsking({ what: "add" })} className={look}>
      {t("SetBranchAdd")}
    </button>
  );
  return (
    <>
      <PageHead
        title={t("SetBranchesTitle")}
        note={t("SetBranchesNote")}
        action={branches && !isEmpty && canChange ? addButton(mainButton) : undefined}
      />
      {!branches && <ListBones />}
      {branches && plan.state === "failed" && (
        <p className={cn(panel, "px-[18px] py-4 font-bold text-(--show-amber-text)")}>{t("SetBranchPlanUnknown")}</p>
      )}
      {branches && details && !canChange && (
        <NotInPlan orgId={orgId} plan={locale === "ar" ? details.nameAr : details.name} hasBranches={!isEmpty} />
      )}
      {isEmpty && canChange && (
        <EmptyList
          picture={
            <>
              <CarShape shape="hatch" tone="outline" className="w-20" />
              <CarShape shape="box" tone="outline" className="w-20" />
            </>
          }
          title={t("SetBranchesEmptyTitle")}
          note={t("SetBranchesEmptyNote")}
        >
          <button type="button" onClick={() => setAsking({ what: "start" })} className={mainButton}>
            {t("SetBranchStart")}
          </button>
          {addButton(outlineButton)}
        </EmptyList>
      )}
      {branches && !isEmpty && (
        <SettingsList>
          {branches.map((branch) => (
            <BranchRow
              key={branch._id}
              branch={branch}
              canChange={canChange}
              onEdit={() => setAsking({ what: "edit", id: branch._id })}
              onClose={() => setAsking({ what: "close", id: branch._id })}
              onReopen={() => change.update({ ...wholeRecord(branch), isActive: true })}
            />
          ))}
        </SettingsList>
      )}
      {/* Last in every state, so a dialog stays when the first branch turns an empty page into a list. */}
      {branches && asking && <Dialog orgId={orgId} asking={asking} branches={branches} change={change} onClose={() => setAsking(null)} />}
    </>
  );
}

function useBranchChange(orgId: Id<"organizations">) {
  const { t } = useLanguage();
  const add = useMutation(api.branches.add);
  const update = useMutation(api.branches.update);
  const start = useMutation(api.branches.migrateToDefaultBranch);
  return {
    add: (branch: ReturnType<typeof sentOf>) => add({ orgId, ...branch, isActive: true }),
    update: async (branch: ReturnType<typeof wholeRecord>) => {
      try {
        await update({ orgId, ...branch });
      } catch (error) {
        throw isManagerGone(error) ? new Error(t("SetBranchManagerLeft"), { cause: error }) : error;
      }
    },
    start: () => start({ orgId }),
  };
}

function NotInPlan({ orgId, plan, hasBranches }: Readonly<{ orgId: Id<"organizations">; plan: string; hasBranches: boolean }>) {
  const { t } = useLanguage();
  return (
    <StatusPanel id="branches-plan" turn={t("SetBranchPlanTurn")} sentence={t("SetBranchPlanHead")}>
      <p>{interpolate(t(hasBranches ? "SetBranchPlanKept" : "SetBranchPlanNow"), { plan: inText(plan) })}</p>
      <Link href={`/${orgId}/settings/billing`} className={cn(mainButton, "mt-5")}>
        {t("SetBranchPlanSee")}
      </Link>
    </StatusPanel>
  );
}

function Dialog({ orgId, asking, branches, change, onClose }: Readonly<{
  orgId: Id<"organizations">;
  asking: Asking;
  branches: readonly Branch[];
  change: ReturnType<typeof useBranchChange>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  // What the page said when the dialog opened: the new branch may arrive before it closes.
  const [wasEmpty] = useState(branches.length === 0);
  const said = (sentence: string, name: string) => interpolate(sentence, { name: inText(name) });

  if (asking.what === "start")
    return (
      <SettingsDialog
        title={t("SetBranchStartTitle")}
        note={said(t("SetBranchStartNote"), FIRST_BRANCH_NAME)}
        ok={t("SetBranchStartOk")}
        onSave={async () => {
          await change.start();
          return t("SetBranchStarted");
        }}
        onClose={onClose}
      />
    );
  if (asking.what === "add")
    return (
      <BranchDialog
        orgId={orgId}
        others={branches.map((branch) => branch.name)}
        title={t("SetBranchAddTitle")}
        note={t(wasEmpty ? "SetBranchAddFirstNote" : "SetBranchAddNote")}
        ok={t("SetBranchAdd")}
        onSave={async (draft) => {
          const sent = sentOf(draft);
          await change.add(sent);
          return said(t("SetBranchAdded"), sent.name);
        }}
        onClose={onClose}
      />
    );

  const branch = branches.find((one) => one._id === asking.id);
  if (!branch) return null;
  if (asking.what === "edit")
    return (
      <BranchDialog
        orgId={orgId}
        branch={branch}
        others={branches.filter((one) => one._id !== branch._id).map((one) => one.name)}
        title={t("SetBranchEditTitle")}
        ok={t("SetBranchSave")}
        onSave={async (draft) => {
          const sent = sentOf(draft);
          await change.update({ ...wholeRecord(branch), ...sent });
          return said(t("SetBranchSaved"), sent.name);
        }}
        onClose={onClose}
      />
    );
  return (
    <SettingsDialog
      title={t("SetBranchCloseTitle")}
      name={branch.name}
      note={t("SetBranchCloseNote")}
      ok={t("SetBranchClose")}
      onSave={async () => {
        await change.update({ ...wholeRecord(branch), isActive: false });
        return said(t("SetBranchCloseDone"), branch.name);
      }}
      onClose={onClose}
    />
  );
}
