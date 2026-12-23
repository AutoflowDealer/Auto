"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { TaskDialogs } from "@/components/tasks/TaskDialogs";
import { BoardSkeleton, FinishedTasks, LoadFailure, OpenTasks, type BoardProps } from "@/components/tasks/TaskWorkspace";
import { boardTimeZone } from "@/components/tasks/taskDays";
import type { Scope } from "@/components/tasks/taskWords";
import { useOpenDialog, useTaskChanges, type TaskAccess } from "@/components/tasks/useTaskQueue";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS as P } from "@/lib/permissions";

export default function TasksPage() {
  return (
    <RoleGuard permissions={[P.VIEW_TASKS]}>
      <TasksContent />
    </RoleGuard>
  );
}

function TasksContent() {
  const { activeOrgId } = useOrg();
  const { membership, hasPermission } = usePermissions();
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  if (!activeOrgId || !membership) return null;
  const access: TaskAccess = {
    create: hasPermission(P.CREATE_TASKS),
    edit: hasPermission(P.EDIT_TASKS),
    remove: hasPermission(P.DELETE_TASKS),
    customers: hasPermission(P.VIEW_CUSTOMERS),
    vehicles: hasPermission(P.VIEW_VEHICLES),
    people: hasPermission(P.VIEW_USERS),
  };
  return (
    <MoneySurfaceErrorBoundary
      key={`${activeOrgId}:${attempt}`}
      fallback={
        <PageFrame className="space-y-6">
          <PageHead title={t("Tasks")} />
          <LoadFailure said={{ t }} onRetry={() => setAttempt((count) => count + 1)} />
        </PageFrame>
      }
    >
      <Board orgId={activeOrgId} me={membership.userId} access={access} />
    </MoneySurfaceErrorBoundary>
  );
}

/** A person's own tasks first; the whole team's are one press away. */
function Board({ orgId, me, access }: { orgId: Id<"organizations">; me: Id<"users">; access: TaskAccess }) {
  const { t, locale } = useLanguage();
  const settings = useOrgSettings();
  const finished = useSearchParams().get("view") === "done";
  const [scope, setScope] = useState<Scope>("mine");
  const [now] = useState(() => Date.now());
  const { dialog, open, close } = useOpenDialog();
  const changes = useTaskChanges(orgId);
  if (settings === undefined)
    return (
      <PageFrame className="space-y-6">
        <PageHead title={t(finished ? "WorkFinishedTitle" : "Tasks")} />
        <BoardSkeleton label={t("WorkLoading")} />
      </PageFrame>
    );
  const say: BoardProps["say"] = (dayStart) => ({
    t,
    locale,
    timeZone: boardTimeZone(settings?.timezone, dayStart),
    today: dayStart ?? now,
  });
  const board: BoardProps = {
    orgId,
    me,
    scope,
    onScope: setScope,
    context: { orgId, access, open },
    say,
    dialogs: (said) =>
      dialog && (
        <TaskDialogs dialog={dialog} orgId={orgId} me={me} said={said} access={access} changes={changes} onClose={close} />
      ),
  };
  return finished ? <FinishedTasks {...board} /> : <OpenTasks {...board} />;
}
