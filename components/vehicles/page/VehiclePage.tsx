"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { carText } from "@/components/vehicles/list/lotWords";
import { useLotFacts, useNow, useReadTurn, type LotSaid } from "@/components/vehicles/list/useLotReads";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { cn } from "@/lib/utils";
import { AskedRow } from "./AskedRow";
import { CarBones } from "./CarBones";
import { CarFigures } from "./CarFigures";
import { CarNow } from "./CarNow";
import { CarPageDialogs, type OpenedDialog } from "./CarPageDialogs";
import { carAccess, COMMITTED, type CarAccess, type CarDialog, type CarPageProps } from "./carPage";
import { CostsRow } from "./CostsRow";
import { DetailsRow, HistoryRow, MarketingRow, ValuationsRow } from "./DetailRows";
import { HoldRow } from "./HoldRow";
import type { CostsDraft } from "./LandedCosts";
import { RepairsRow } from "./RepairsRow";
import { useCarParts, useCarRead, type CarRow } from "./useCarReads";
import { useCarSettings } from "./useCarSettings";

type Shared = Readonly<{ orgId: Id<"organizations">; access: CarAccess; said: LotSaid }>;

function Back({ orgId }: Readonly<{ orgId: string }>) {
  const { t, locale } = useLanguage();
  return (
    <Link
      href={`/${orgId}/vehicles`}
      className="-my-2 inline-flex min-h-11 items-center gap-2 rounded-lg font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
    >
      <span aria-hidden>{locale === "ar" ? "→" : "←"}</span>
      {t("CarBack")}
    </Link>
  );
}

/** One answer for a wrong address, a removed car and a car of another dealership: which it was is nobody's to learn. */
function NotFound({ orgId }: Readonly<{ orgId: string }>) {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <PageHead title={t("CarNotFound")} note={t("CarNotFoundNote")} />
      <Link href={`/${orgId}/vehicles`} className={mainButton}>
        {t("CarAllCars")}
      </Link>
    </PageFrame>
  );
}

function Failure({ orgId, onRetry }: Readonly<{ orgId: string; onRetry: () => void }>) {
  const { t } = useLanguage();
  return (
    <PageFrame className="space-y-7">
      <Back orgId={orgId} />
      <PageHead title={t("CarPageName")} />
      <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
        <p className="text-lg font-bold">{t("CarFailed")}</p>
        <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>
          {t("WorkRetry")}
        </button>
      </div>
    </PageFrame>
  );
}

/** Changing the car itself. Someone who may not change it asks for the change. The server moves no sold or held car. */
function CarActions({ access, said, car, open }: Pick<CarPageProps, "access" | "said" | "car" | "open">) {
  const { t } = said;
  const free = !COMMITTED.has(car.status);
  const mayChange = access.edit || access.askEdit;
  const changes: readonly (readonly [CarDialog, string])[] = [
    ...(mayChange ? ([[{ kind: "edit" }, access.edit ? "LotEdit" : "LotAskEditAction"]] as const) : []),
    ...(mayChange && free ? ([[{ kind: "status" }, access.edit ? "LotStatusAction" : "LotAskStatusAction"]] as const) : []),
    ...(access.remove && free ? ([[{ kind: "archive" }, "LotArchive"]] as const) : []),
  ];
  if (changes.length === 0) return null;
  return (
    <div role="group" aria-label={t("CarActions")} className="flex flex-wrap gap-2.5">
      {changes.map(([dialog, words]) => (
        <button key={words} type="button" aria-haspopup="dialog" onClick={() => open(dialog)} className={cn(outlineButton, "px-4")}>
          {t(words)}
        </button>
      ))}
    </div>
  );
}

type Drafts = Readonly<{ costs: CostsDraft; setCosts: (draft: CostsDraft) => void }>;

function Car({ costs, setCosts, ...props }: CarPageProps & Drafts) {
  const { orgId, said, car } = props;
  const { t } = said;
  const [holdAsked, setHoldAsked] = useState(0);
  return (
    <PageFrame className="space-y-7">
      <div className="space-y-3">
        <Back orgId={orgId} />
        <PageHead name={t("CarPageName")} title={carText(said, car)} note={car.vin && <bdi>{car.vin}</bdi>} />
      </div>
      <CarNow {...props} showHold={() => setHoldAsked((count) => count + 1)} />
      <CarFigures {...props} />
      <section aria-label={t("CarRows")}>
        <ClosedRows>
          <AskedRow {...props} />
          <HoldRow {...props} asked={holdAsked} />
          <CostsRow {...props} draft={costs} setDraft={setCosts} />
          <RepairsRow {...props} />
          <DetailsRow {...props} />
          <ValuationsRow {...props} />
          <MarketingRow {...props} />
          <HistoryRow {...props} />
        </ClosedRows>
      </section>
      <CarActions {...props} />
    </PageFrame>
  );
}

/** A car that was found. Its dialogs and typed costs are kept here, so another try at a failed read does not empty them. */
function FoundCar({ fresh, failed, archived, ...shared }: Shared & Readonly<{
  car: CarRow;
  /** Whether `car` is what the server answers now. */
  fresh: boolean;
  /** Set when the car was read before and the latest read failed. */
  failed: (() => void) | null;
  archived: (state: "going" | "gone" | "stayed") => void;
}>) {
  const { orgId, access, said, car } = shared;
  const parts = useCarParts(orgId, car._id, access);
  const cars = useMemo(() => [car], [car]);
  const { factOf, waitingUnsure } = useLotFacts(orgId, cars, useReadTurn(said));
  const [opened, setOpened] = useState<OpenedDialog>(null);
  const [costs, setCosts] = useState<CostsDraft>(null);
  return (
    <>
      {failed ? (
        <Failure orgId={orgId} onRetry={failed} />
      ) : (
        <Car
          {...shared}
          parts={parts}
          fact={factOf(car)}
          waitingUnsure={waitingUnsure}
          open={(dialog) => setOpened({ dialog, car })}
          costs={costs}
          setCosts={setCosts}
        />
      )}
      <CarPageDialogs {...shared} fresh={fresh} parts={parts} opened={opened} setOpened={setOpened} archived={archived} />
    </>
  );
}

function CarOfLink({ linkValue, ...shared }: Shared & Readonly<{ linkValue: string }>) {
  const { orgId } = shared;
  const router = useRouter();
  const read = useCarRead(orgId, linkValue);
  const [held, setHeld] = useState<CarRow | null>(null);
  const [leaving, setLeaving] = useState(false);
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);
  // Set while rendering, as React documents for what follows from an earlier render.
  if (read.state === "ready" && read.data !== held) setHeld(read.data);
  if (read.state === "gone" && held !== null) setHeld(null);

  if (read.state === "gone") return leaving ? <CarBones /> : <NotFound orgId={orgId} />;
  const car = read.state === "ready" ? read.data : held;
  if (!car) return read.state === "failed" ? <Failure orgId={orgId} onRetry={read.retry} /> : <CarBones />;
  return (
    <FoundCar
      {...shared}
      car={car}
      fresh={read.state === "ready"}
      failed={read.state === "failed" ? read.retry : null}
      archived={(state) => {
        // The answer may come once another page is open, and nobody asked to leave that one.
        if (!here.current) return;
        setLeaving(state !== "stayed");
        if (state === "gone") router.push(`/${orgId}/vehicles`);
      }}
    />
  );
}

/** One car: what is true of it now, whose turn it is, and everything known about it. */
export function VehiclePage({ linkValue }: Readonly<{ linkValue: string }>) {
  const { activeOrgId } = useOrg();
  const { membership, hasPermission } = usePermissions();
  const { t, locale } = useLanguage();
  const settings = useCarSettings();
  const now = useNow();
  if (!activeOrgId || !membership || settings === undefined) return <CarBones />;
  return (
    <CarOfLink
      key={`${activeOrgId}/${linkValue}`}
      orgId={activeOrgId}
      linkValue={linkValue}
      access={carAccess((permission) => hasPermission(permission))}
      // Without the settings the currency is not known, and an amount is then shown without one.
      said={{ t, locale, now, timeZone: resolveOrgTimeZone(settings?.timezone), currency: settings ? settings.currency || "JOD" : "" }}
    />
  );
}
