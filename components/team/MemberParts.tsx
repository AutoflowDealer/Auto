"use client";
import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { Check, Minus } from "lucide-react";
import { counted } from "@/components/dashboard/showroom/wording";
import { Toggle } from "@/components/notifications/Toggle";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { inText } from "@/components/settings/settingsChange";
import { useDueSummary } from "@/components/tasks/useTaskReads";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { abilitiesOf, nameOf, type Person, type Role, type SideRead } from "./teamFacts";
import { refusalKey } from "./teamRefusals";

type Props = Readonly<{ orgId: Id<"organizations">; person: Person }>;

/** Their open tasks and how many are late. The server stops counting at a limit and says so: then it is "at least". */
export function OpenWork({ orgId, person }: Props) {
  const { t, locale } = useLanguage();
  const { read } = useDueSummary({ orgId, assignedTo: person.userId });
  return (
    <section aria-labelledby="member-work">
      <h2 id="member-work" className="mb-2 text-lg font-extrabold">
        {t("CrewWork")}
      </h2>
      <div className="border-y py-4">
        {read.state === "failed" && (
          <div role="alert" className="flex flex-wrap items-center gap-3">
            <p className="font-bold">{t("CrewWorkFailed")}</p>
            <button type="button" onClick={read.retry} className={cn(outlineButton, "px-4")}>
              {t("WorkRetry")}
            </button>
          </div>
        )}
        {(read.state === "loading" || read.state === "refreshing") && (
          <p role="status">
            <span className="sr-only">{t("Loading")}</span>
            <span aria-hidden className={cn(skeletonBar, "block h-5 w-44")} />
          </p>
        )}
        {read.state === "ready" && <WorkCount data={read.data} said={{ t, locale }} />}
      </div>
    </section>
  );
}

function WorkCount({ data, said }: Readonly<{
  data: Extract<ReturnType<typeof useDueSummary>["read"], { state: "ready" }>["data"];
  said: Parameters<typeof counted>[0];
}>) {
  const { late, days, later } = data;
  const all = [late, ...days, later];
  const open = all.reduce((sum, one) => sum + one.count, 0);
  const inWords = (family: "CrewTasks" | "CrewLate", count: number, capped: boolean) =>
    capped ? interpolate(said.t(`${family}More`), { n: count }) : counted(said, family, count);
  return (
    <p className="flex flex-wrap justify-between gap-x-6 gap-y-1">
      <span className="font-extrabold">{inWords("CrewTasks", open, all.some((one) => one.capped))}</span>
      {open > 0 && (
        <span className={late.count > 0 ? "font-bold text-(--show-accent-text)" : "text-muted-foreground"}>
          {inWords("CrewLate", late.count, late.capped)}
        </span>
      )}
    </p>
  );
}

/**
 * The choice to leave this person out of automatic leads. Shows what is stored: a refused change leaves it.
 * Off promises no leads: the server also asks for a role that takes them (convex/utils/leadAssignment.ts).
 */
export function LeadSwitch({ orgId, person }: Props) {
  const { t } = useLanguage();
  const setExcluded = useMutation(api.memberships.setLeadAutoAssignmentExcluded);
  // Null for someone who may not see the settings: then nothing is said about them.
  const settings = useOrgSettings();
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const busy = useRef(false);

  async function change(excluded: boolean) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setRefused(null);
    try {
      await setExcluded({ orgId, membershipId: person._id, excluded });
      toast.success(interpolate(t(excluded ? "CrewLeadsOut" : "CrewLeadsIn"), { name: inText(nameOf(person, t)) }));
    } catch (error) {
      setRefused(t(refusalKey(error)));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return (
    <section className="space-y-1.5">
      <Toggle
        label={t("CrewLeads")}
        note={t("CrewLeadsNote")}
        on={person.excludeFromLeadAutoAssignment}
        busy={saving}
        onChange={change}
      />
      {settings && settings.generatedLeadAutoAssignmentEnabled !== true && (
        <p className="text-[0.9375rem] font-bold text-(--show-amber-text)">{t("CrewLeadsOff")}</p>
      )}
      {refused && (
        <p role="alert" className="font-bold text-(--show-accent-text)">
          {refused}
        </p>
      )}
    </section>
  );
}

/** The main things their role allows and does not, worked out from its permissions and never from its name. */
export function Allowed({ role }: Readonly<{ role: SideRead<Role> }>) {
  const { t } = useLanguage();
  if (role === "loading") return <p role="status" className="text-muted-foreground">{t("CrewCanReading")}</p>;
  if (role === "failed") return <p role="alert" className="font-bold">{t("CrewCanFailed")}</p>;
  const { can, cannot } = abilitiesOf(role);
  const column = (title: string, list: readonly string[], Mark: typeof Check, look: string) =>
    list.length > 0 && (
      <section>
        <h2 className="mb-2 text-lg font-extrabold">{title}</h2>
        <ul className="space-y-2.5">
          {list.map((one) => (
            <li key={one} className="flex items-start gap-3">
              <Mark aria-hidden className={cn("mt-0.5 size-5 shrink-0", look)} />
              {t(one)}
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <div className="grid gap-7 @min-[560px]:grid-cols-2">
      {column(t("CrewCan"), can, Check, "text-[#2c664c] dark:text-[#93d3b2]")}
      {column(t("CrewCannot"), cannot, Minus, "text-muted-foreground")}
    </div>
  );
}
