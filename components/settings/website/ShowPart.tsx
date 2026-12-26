"use client";
import { Toggle } from "@/components/notifications/Toggle";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Warning } from "@/components/settings/EditParts";
import { PartFrame, PartGroup } from "./PartFrame";
import { hidesEveryCar, isBloom, isKinetic, switchLabel, websiteFormsFor, type Part, type SwitchName } from "./siteFacts";
import type { SiteEdits } from "./useSite";

const CARS = ["price", "photos", "sold", "noPhotos", "noPrice"] as const;
const DETAILS = ["trim", "mileage", "gearbox", "fuel", "colour"] as const;


/** Which cars, which of their details, and which requests. Only switches that some code reads are here. */
export function ShowPart({ site, onGo }: Readonly<{ site: SiteEdits; onGo: (part: Part | null) => void }>) {
  const { t } = useLanguage();
  const { values, changed, change } = site.switches;
  const none = hidesEveryCar(values);
  const bloom = isBloom(site.look.values.templateId);

  function noteFor(name: SwitchName): string | undefined {
    if (name === "sold") return t("SiteSoldNote");
    if (name === "chassis") return t("SiteChassisNote");
    if (name !== "price") return undefined;
    if (bloom) return t("SiteBloomPriceNote");
    return isKinetic(site.look.values.templateId) ? `${t("SitePriceNote")} ${t("SitePriceCalculator")}` : t("SitePriceNote");
  }
  const rows = (names: readonly SwitchName[]) =>
    names.map((name) => (
      <li key={name} className="border-b py-1.5">
        <Toggle
          label={t(switchLabel(name))}
          note={noteFor(name)}
          on={values[name].enabled}
          onChange={(enabled) => change(name, { ...values[name], enabled })}
        />
        {name === "noPrice" && none.price && <Warning>{t("SiteNoCarsPrice")}</Warning>}
        {name === "noPhotos" && none.photos && <Warning>{t("SiteNoCarsPhotos")}</Warning>}
      </li>
    ));
  // Switched on in the past, it can only be switched off here.
  const details: readonly SwitchName[] = values.chassis.enabled || changed.chassis ? [...DETAILS, "chassis"] : DETAILS;
  return (
    <PartFrame site={site} part="show" note={t("SiteWaits")} onGo={onGo}>
      <PartGroup
        title={t("SiteCars")}
        note={
          <>
            <p>{t("SiteCarsNote")}</p>
            <p>{t("SiteNetworkAtOnce")}</p>
          </>
        }
      >
        <ul>{rows(bloom ? ["available", ...CARS, "calculator"] : CARS)}</ul>
      </PartGroup>
      {bloom && <PartGroup title={t("SiteBloomContactLinks")} note={<p>{t("SiteBloomContactNote")}</p>}>
        <ul>{rows(["logo", "branches", "phoneLinks", "whatsappLinks", "showroomAddress"])}</ul>
      </PartGroup>}
      <PartGroup title={t("SiteDetails")}>
        <ul>{rows(details)}</ul>
      </PartGroup>
      <PartGroup title={t("SiteForms")} note={<p>{t(bloom ? "SiteBloomFormsNote" : "SiteFormsNote")}</p>}>
        <ul>{rows(websiteFormsFor(site.look.values.templateId))}</ul>
      </PartGroup>
    </PartFrame>
  );
}
