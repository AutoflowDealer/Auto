"use client";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { carShapeFor, CarShape, PersonShape } from "@/components/page-kit/CarShape";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, panel } from "@/components/page-kit/styles";
import { daysLater, firstInstantOf, wallTimeOf } from "@/components/tasks/taskDays";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateVehicleStatus } from "@/lib/i18n/statusLabels";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { buildWhatsAppDeepLink } from "@/lib/whatsappDeepLink";
import { LeadBones } from "./LeadBones";
import { LeadFailure } from "./LeadBoundary";
import { leadDate } from "./leadDates";
import { leadSource } from "./leadDisplay";
import { LeadDetails } from "./LeadDetails";
import { LeadDialogs, type OpenLeadDialog } from "./LeadDialogs";
import { LeadNow, Steps, type LeadContext } from "./LeadNow";
import { isClosed, isolated, leadFromDetail, type Wait } from "./leadView";
import { useLeadEditor, type CurrentLead, type LeadEditor } from "./useLeadEditor";
import {
  dataOf,
  isNotOnList,
  useAroundLead,
  useDealerClock,
  useLeadPage,
  useOneLead,
  type LeadHistory,
  type LeadMessages,
  type LeadPage,
  type Read,
} from "./useLeadReads";

type Detail = FunctionReturnType<typeof api.leads.get>;

function Back({ page: { orgId, said } }: Readonly<{ page: LeadPage }>) {
  return (
    <Link
      prefetch={false}
      href={`/${orgId}/leads`}
      className="inline-flex min-h-11 items-center gap-1.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
    >
      <ChevronRight aria-hidden className="size-4 ltr:rotate-180" />
      {said.t("ProspectTitle")}
    </Link>
  );
}

/**
 * Since when they wait, by the server's own rule. Messages past those it sent may be older still: when only
 * those wait, they have waited at least since the oldest one that was sent.
 */
function waitOf(messages: LeadMessages | null): Wait | null {
  if (!messages || messages.waitingCount === 0 || messages.messages.length === 0) return null;
  const waiting = messages.messages.filter((message) => message.waiting);
  const since = Math.min(...(waiting.length > 0 ? waiting : messages.messages).map(({ createdAt }) => createdAt));
  return { since, atLeast: messages.waitingCount > waiting.length };
}

/** The car they want, what it is offered for, and the way to it. */
function CarBox({ context, vehicle }: Readonly<{ context: LeadContext; vehicle: Detail["vehicle"] }>) {
  const { page, lead, open } = context;
  const { orgId, access, said } = page;
  const { t, locale } = said;
  const change = access.edit && access.cars && !isClosed(lead);
  if (!vehicle || !lead.car)
    return change ? (
      <section aria-labelledby="lead-car" className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="lead-car" className="text-lg font-extrabold">
          {t("ProspectNoCar")}
        </h2>
        <Steps steps={[{ label: t("ProspectPickCar"), dialog: { kind: "car", lead } }]} open={open} />
      </section>
    ) : null;
  return (
    <section aria-labelledby="lead-car">
      <h2 id="lead-car" className="mb-3 text-lg font-extrabold">
        {t("ProspectTheirCar")}
      </h2>
      <div className={cn(panel, "flex flex-wrap items-center gap-x-5 gap-y-3 p-4 [--car-surface:var(--show-panel)]")}>
        <div className="w-20 shrink-0">
          <CarShape shape={carShapeFor(vehicle)} tone={isClosed(lead) ? "past" : "sold"} />
        </div>
        <div className="min-w-0 flex-[1_1_170px]">
          <p className="font-bold">
            <bdi>{lead.car.name}</bdi>
          </p>
          <p className="text-sm text-muted-foreground">
            {translateVehicleStatus(vehicle.status, t)}
            {vehicle.sellingPrice != null && (
              <>
                {" · "}
                {t("ProspectAsking")} <bdi dir="ltr">{formatMoneyDisplay(vehicle.sellingPrice, "JOD", locale)}</bdi>
              </>
            )}
            {" · "}
            {vehicle.vin ? <bdi dir="ltr">{vehicle.vin}</bdi> : t("VinPending")}
          </p>
        </div>
        <Steps
          steps={[
            access.cars && { label: t("ProspectOpenCar"), href: `/${orgId}/vehicles?highlightId=${lead.car.id}` },
            change && { label: t("ProspectChangeCar"), dialog: { kind: "car", lead } },
          ]}
          open={open}
        />
      </div>
    </section>
  );
}

function OnList({ page, open, detail, messages, history }: Readonly<{
  page: LeadPage;
  open: LeadContext["open"];
  detail: Detail;
  messages: Read<LeadMessages>;
  history: Read<LeadHistory>;
}>) {
  const { orgId, access, said } = page;
  const { t, now, locale } = said;
  const lead = leadFromDetail(detail);
  const timeZone = useDealerClock(page);
  const { relations, sale } = useAroundLead(orgId, {
    customerId: access.customers ? lead.customerId : undefined,
    wonLeadId: lead.stage === "WON" && access.sales ? lead.id : undefined,
  });
  // Until midnight at the dealership; without its clock only what is already late is sure.
  const dayEnds = timeZone ? firstInstantOf(daysLater({ date: wallTimeOf(now, timeZone).date, time: "00:00" }, 1), timeZone) : now;
  const [due] = (dataOf(relations)?.tasks ?? [])
    .filter((task) => task.leadId === lead.id && task.status === "PENDING" && task.dueDate < dayEnds)
    .sort((a, b) => a.dueDate - b.dueDate);
  const context: LeadContext = { page, lead, open, clock: { t, locale, timeZone, today: now } };
  const over = isClosed(lead);
  const waiting = waitOf(dataOf(messages));
  const phone = detail.customer?.whatsapp || lead.phone;
  const whatsApp = phone && buildWhatsAppDeepLink(phone, interpolate(t("LeadWhatsAppGreeting"), { name: detail.customer?.firstName ?? "" }));
  const from = leadSource(lead.source, locale);
  const has = lead.seller ? interpolate(t("ProspectWith"), { seller: isolated(lead.seller.name || t("Unknown")) }) : t("ProspectNobody");
  const tone = over ? "idle" : waiting || lead.stage === "NEW" ? "accent" : "idle";
  return (
    <PageFrame className="space-y-6">
      <div>
        <Back page={page} />
        <PageHead
          title={
            <span className="flex items-center gap-3">
              <span aria-hidden className="w-9 shrink-0 [&_svg]:w-full">
                <PersonShape tone={tone} />
              </span>
              <bdi className="min-w-0 [overflow-wrap:anywhere]">{lead.name || t("UnknownCustomer")}</bdi>
            </span>
          }
          note={[from, has].filter(Boolean).join(" · ")}
          action={
            <Steps
              steps={[
                whatsApp && { label: t("WhatsApp"), href: whatsApp, out: true },
                lead.phone && { label: t("ProspectCall"), href: `tel:${lead.phone}` },
                access.edit && { label: t("ProspectEdit"), dialog: { kind: "edit", lead } },
              ]}
              open={open}
            />
          }
        />
      </div>
      <LeadNow context={context} wait={waiting} messages={messages} tasks={relations} due={due} sale={sale} />
      <CarBox context={context} vehicle={detail.vehicle} />
      <LeadDetails context={context} detail={detail} messages={messages} history={history} relations={relations} />
    </PageFrame>
  );
}

/** Its record is kept after it is removed, so who removed it can be said, and it can come back. */
function OffList({ page, editor, leadId, history }: Readonly<{
  page: LeadPage;
  editor: LeadEditor;
  leadId: Id<"leads">;
  history: Read<LeadHistory>;
}>) {
  const { access, said } = page;
  const { t, locale } = said;
  const [saving, setSaving] = useState(false);
  if (history.state === "loading") return <LeadBones />;
  if (history.state === "failed" && !isNotOnList(history.error)) return <LeadFailure back={<Back page={page} />} onRetry={history.retry} />;
  const removed = (dataOf(history) ?? []).find(({ action }) => action === "DELETED" || action === "RESTORED");
  const known = removed?.action === "DELETED" ? removed : undefined;
  const stillLost = known?.fromValue === "LOST";
  async function restore() {
    setSaving(true);
    // Once it is back the page shows the lead by itself.
    await editor.restore(leadId, stillLost).finally(() => setSaving(false));
  }
  const say = (children: ReactNode) => <p className="mt-1 text-muted-foreground">{children}</p>;
  return (
    <PageFrame className="space-y-6">
      <div>
        <Back page={page} />
        <PageHead title={t(known ? "ProspectGoneTitle" : "ProspectMissingTitle")} />
      </div>
      <div className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
        {known ? (
          <>
            <p className="text-lg font-bold">
              {interpolate(t("ProspectGoneBy"), {
                name: isolated(known.isSystemActor ? t("ProspectDidItself") : known.actorName),
                date: leadDate(known.createdAt, locale),
              })}
            </p>
            {say(t(stillLost ? "ProspectGoneNoteLost" : "ProspectGoneNote"))}
            {access.edit && access.remove && (
              <button type="button" disabled={saving} onClick={restore} className={cn(mainButton, "mt-4 disabled:opacity-70")}>
                {t(saving ? "WorkSaving" : "ProspectRestore")}
              </button>
            )}
          </>
        ) : (
          <>
            <p className="text-lg font-bold">{t("ProspectMissing")}</p>
            {say(t("ProspectMissingNote"))}
          </>
        )}
      </div>
    </PageFrame>
  );
}

function One({ page, leadId }: Readonly<{ page: LeadPage; leadId: Id<"leads"> }>) {
  const { lead, messages, history } = useOneLead(page.orgId, leadId);
  const [dialog, setDialog] = useState<OpenLeadDialog | null>(null);
  // Anything but the server's own "not on the list" is a failure, never "not found".
  const gone = lead.state === "failed" && isNotOnList(lead.error);
  const failed = lead.state === "failed" && !gone;
  const live = lead.state === "ready" ? leadFromDetail(lead.data) : gone ? null : undefined;
  const current: CurrentLead = (id) => (id === leadId ? live : undefined);
  const editor = useLeadEditor(page, current);
  return (
    <>
      {lead.state === "loading" && <LeadBones />}
      {lead.state === "ready" && <OnList page={page} open={setDialog} detail={lead.data} messages={messages} history={history} />}
      {gone && <OffList page={page} editor={editor} leadId={leadId} history={history} />}
      {failed && <LeadFailure back={<Back page={page} />} onRetry={lead.retry} />}
      {/* Beside the page and not inside it: what is being typed stays when the lead is removed meanwhile. */}
      {dialog && <LeadDialogs dialog={dialog} unchecked={failed} page={page} editor={editor} current={current} onClose={() => setDialog(null)} />}
    </>
  );
}

/** One person who asked about a car: what they need from us now, the car, and everything else closed. */
export function LeadWorkspace({ leadId }: Readonly<{ leadId: Id<"leads"> }>) {
  const page = useLeadPage();
  return page ? <One key={`${page.orgId}:${leadId}`} page={page} leadId={leadId} /> : <LeadBones />;
}
