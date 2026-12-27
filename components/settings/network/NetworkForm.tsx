"use client";
import { useMutation } from "convex/react";
import { useRef } from "react";
import { ClashNotices, EditList, EditText, Hint } from "@/components/settings/EditParts";
import { Refusal } from "@/components/settings/settingsChange";
import { useEdits } from "@/components/settings/useEdits";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { MOST_AREAS, MOST_MAKES, storedFields, type NetworkFields, type Profile } from "./networkFacts";

const LABEL = {
  areas: "NetworkAreas",
  brandsCarried: "NetworkMakes",
  whatsappNumber: "NetworkWhatsapp",
} as const satisfies Record<keyof NetworkFields, string>;

/** The three fields of the network page, over the newest stored profile. */
export function useNetworkFields(profile: Profile | null) {
  const edits = useEdits<NetworkFields>(storedFields(profile));
  const { areas, brandsCarried } = edits.values;
  return { ...edits, tooMany: areas.length > MOST_AREAS || brandsCarried.length > MOST_MAKES };
}
export type NetworkEdits = ReturnType<typeof useNetworkFields>;

/**
 * `updateProfile` replaces the whole profile, so every call names each field, and says whether the
 * dealer is listed. Two at once would undo each other: while one is on its way, another is refused in
 * words. Once it lands the page holds the new profile, because Convex answers a mutation only after
 * its queries caught up (`removeCompleted` in convex/src/browser/sync/request_manager.ts).
 */
export function useSaveProfile(orgId: Id<"organizations">) {
  const { t } = useLanguage();
  const update = useMutation(api.marketplaceDealers.updateProfile);
  const running = useRef<"NetworkStillSaving" | "NetworkStillLeaving" | null>(null);
  return async ({ areas, brandsCarried, whatsappNumber }: NetworkFields, isOptedIn: boolean): Promise<void> => {
    if (running.current) throw new Refusal(t(running.current));
    running.current = isOptedIn ? "NetworkStillSaving" : "NetworkStillLeaving";
    try {
      await update({ orgId, isOptedIn, areas, brandsCarried, whatsappNumber });
    } finally {
      running.current = null;
    }
  };
}
export type SaveProfile = ReturnType<typeof useSaveProfile>;

/** Areas, makes and the WhatsApp number, with the choice between two versions when there are two. */
export function NetworkForm({ profile, edits, busy = false }: Readonly<{
  profile: Profile | null;
  edits: NetworkEdits;
  busy?: boolean;
}>) {
  const { t, locale } = useLanguage();
  const { values, change } = edits;
  const stored = storedFields(profile);
  const inWords = (value: string[] | string | undefined) =>
    Array.isArray(value) ? value.join(locale === "ar" ? "، " : ", ") : (value ?? "");
  // While a save is on its way, the stored value changes because of it and not because of somebody else.
  const clashes = (busy ? [] : edits.clashes).map((key) => ({
    key,
    field: t(LABEL[key]),
    now: inWords(stored[key]),
    keepMine: () => edits.keepMine(key, values[key]),
    takeTheirs: () => edits.drop(key),
  }));
  return (
    <div className="grid gap-5 sm:col-span-full">
      <ClashNotices clashes={clashes} />
      <div>
        <EditList
          label={t("NetworkAreas")}
          value={values.areas}
          onChange={(areas) => change("areas", areas)}
          error={values.areas.length > MOST_AREAS ? interpolate(t("NetworkAreasMany"), { n: values.areas.length }) : undefined}
        />
        <Hint className="mt-1">{t("NetworkAreasNote")}</Hint>
      </div>
      <div>
        <EditList
          label={t("NetworkMakes")}
          value={values.brandsCarried}
          onChange={(makes) => change("brandsCarried", makes)}
          error={
            values.brandsCarried.length > MOST_MAKES
              ? interpolate(t("NetworkMakesMany"), { n: values.brandsCarried.length })
              : undefined
          }
        />
        <Hint className="mt-1">{t("NetworkMakesNote")}</Hint>
      </div>
      <div>
        <EditText
          optional
          label={t("NetworkWhatsapp")}
          value={values.whatsappNumber}
          // The server stores an emptied number as no number.
          unset
          onChange={(number) => change("whatsappNumber", number)}
        />
        <Hint className="mt-1">{t("NetworkWhatsappNote")}</Hint>
      </div>
    </div>
  );
}
