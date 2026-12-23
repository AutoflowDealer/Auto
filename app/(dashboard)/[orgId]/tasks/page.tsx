"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { LoadFailure, type BoardProps } from "@/components/tasks/TaskBoard";
import { TaskDialogs } from "@/components/tasks/TaskDialogs";
import { FinishedTasks, OpenTasks } from "@/components/tasks/TaskWorkspace";
import type { Scope } from "@/components/tasks/taskWords";
import { useOpenDialog, useTaskChanges, type TaskAccess } from "@/components/tasks/useTaskQueue";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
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
  const finished = useSearchParams().get("view") === "done";
  const [scope, setScope] = useState<Scope>("mine");
  const [now] = useState(() => Date.now());
  const { dialog, open, close } = useOpenDialog();
  const changes = useTaskChanges(orgId);
  // The dealership's clock, in this order: what the board's own read said, what a read here said before, and the
  // settings the dashboard already loads, by the server's rule. Those are null for someone who may not see them.
  const settings = useOrgSettings();
  const [saidBefore, setSaidBefore] = useState<string | null>(null);
  const clock = saidBefore ?? (settings ? resolveOrgTimeZone(settings.timezone) : null);
  const say: BoardProps["say"] = (timeZone, dayStart = now) => ({ t, locale, timeZone: timeZone ?? clock, today: dayStart });
  const board: BoardProps = {
    orgId,
    me,
    scope,
    onScope: setScope,
    context: { orgId, access, open },
    say,
    settingsComing: settings === undefined,
    onTimeZone: setSaidBefore,
    dialogs: (said) =>
      dialog && (
        <TaskDialogs dialog={dialog} orgId={orgId} me={me} said={said} access={access} changes={changes} onClose={close} />
      ),
  };
  return finished ? <FinishedTasks {...board} /> : <OpenTasks {...board} />;
}
