"use client";
import { useMutation } from "convex/react";
import { useState } from "react";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Hint, Warning } from "@/components/settings/EditParts";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText, Refusal } from "@/components/settings/settingsChange";
import { TextField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { platformDomainForSlug, RESERVED_WEBSITE_SUBDOMAINS, validateSubdomainSlug } from "@/convex/websiteConfig";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { OwnedAddress } from "./OwnedAddress";
import { PartFrame } from "./PartFrame";
import { freeName, reasonKey, type Part, type Standing } from "./siteFacts";
import { useNewestAddress, type SiteEdits } from "./useSite";

/** The address never goes along with another save: it changes only from the dialog. */
export function AddressPart({ orgId, site, onGo, onChange }: Readonly<{
  orgId: Id<"organizations">;
  site: SiteEdits;
  onGo: (part: Part | null) => void;
  onChange: () => void;
}>) {
  const { t } = useLanguage();
  const { address, ownAddress, waiting, openAt } = site.standing;
  return (
    <PartFrame site={site} part="address" note={t("SiteWaits")} onGo={onGo}>
      <div className={cn(panel, "space-y-3 px-[18px] py-[22px] @min-[640px]:p-8")}>
        {address ? (
          <>
            <p className="text-[0.9375rem] text-muted-foreground">{t("SiteAddressNow")}</p>
            <p className="text-[1.1875rem] font-extrabold [overflow-wrap:anywhere]">
              <bdi>{address}</bdi>
            </p>
            {ownAddress && <p>{t("SiteAddressOwn")}</p>}
            {waiting && <Warning>{interpolate(t("SiteOldAddress"), { next: inText(address), now: inText(openAt ?? "") })}</Warning>}
          </>
        ) : (
          <>
            <p className="text-[1.1875rem] font-extrabold">{t("SiteNoAddress")}</p>
            <p>{t("SiteNoAddressNote")}</p>
          </>
        )}
        <button type="button" onClick={onChange} className={outlineButton}>
          {t(address ? "SiteChangeAddress" : "SiteChooseAddress")}
        </button>
      </div>
      <OwnedAddress key={orgId} orgId={orgId} site={site} />
    </PartFrame>
  );
}

/** Asks for the new free address and says what changing it does. */
export function AddressDialog({ orgId, standing, onClose }: Readonly<{
  orgId: Id<"organizations">;
  standing: Standing;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const newestAddress = useNewestAddress(orgId);
  const check = useMutation(api.websites.checkSubdomain);
  const saveDraft = useMutation(api.websites.saveDraft);
  // What it was when the question opened: the answer is about leaving that one.
  const [opened] = useState(standing.address);
  const [typed, setTyped] = useState(freeName(opened));
  const [problem, setProblem] = useState<string>();
  const name = typed.trim().toLowerCase();

  function refuseIfMoved(): void {
    const address = newestAddress();
    // Not known any more, as once the page was left: it could be one the owner never saw.
    if (address === undefined) throw new Refusal(t("WorkSaveFailed"));
    if (address !== opened) throw new Refusal(interpolate(t("SiteAddressMoved"), { address: inText(address ?? "") }));
  }

  function problemWith(): string | undefined {
    if (RESERVED_WEBSITE_SUBDOMAINS.has(name)) return t("SiteAddressReserved");
    if (!validateSubdomainSlug(name).ok) return t("SiteAddressBad");
    return platformDomainForSlug(name) === opened ? t("SiteAddressSame") : undefined;
  }
  async function save(): Promise<SaveAnswer> {
    const found = problemWith();
    setProblem(found);
    if (found) return false;
    refuseIfMoved();
    const answer = await check({ orgId, slug: name });
    if (!answer.available) {
      setProblem(t("SiteAddressTaken"));
      return false;
    }
    // Again: somebody may have changed it while the name was being checked.
    refuseIfMoved();
    try {
      await saveDraft({ orgId, subdomainSlug: name });
    } catch (error) {
      // Somebody took it between the check and the save.
      if (reasonKey(error) !== "SiteAddressTaken") throw error;
      setProblem(t("SiteAddressTaken"));
      return false;
    }
    return t("SiteAddressSaved");
  }
  return (
    <SettingsDialog
      title={t(opened ? "SiteAddressTitle" : "SiteChooseAddress")}
      name={opened ?? undefined}
      note={t(standing.live ? "SiteAddressLive" : "SiteAddressWait")}
      ok={t(opened ? "SiteChangeAddress" : "SiteChooseAddress")}
      onSave={save}
      onClose={onClose}
    >
      {standing.ownAddress && (
        <div className="sm:col-span-full">
          <Warning>{t("SiteAddressOwnNote")}</Warning>
        </div>
      )}
      <div className="sm:col-span-full">
        <TextField label={t("SiteAddressName")} value={typed} onChange={setTyped} error={problem} />
        <Hint className="mt-1 [overflow-wrap:anywhere]">
          {interpolate(t("SiteAddressHint"), { address: inText(platformDomainForSlug(name || "example")) })}
        </Hint>
      </div>
    </SettingsDialog>
  );
}
