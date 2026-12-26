"use client";
import { useConvex, useMutation } from "convex/react";
import { useRef, useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Clash } from "@/components/settings/EditParts";
import { inText, Refusal, useRefusalWords } from "@/components/settings/settingsChange";
import { useEdits } from "@/components/settings/useEdits";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { GENERIC_ERROR_MESSAGE, getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import {
  availableDesigns, designKey, FORMS, reasonKey, storedLook, storedRules, storedSwitches, SWITCHES, switchLabel, whereItStands,
  type FormName, type Look, type Rules, type Site, type SwitchName, type Switches,
} from "./siteFacts";

const LOOK_LABEL = {
  templateId: "SiteDesign",
  languages: "SiteFirstLanguage",
  primaryColor: "SiteColour",
  secondaryColor: "SiteSecondColour",
  heroTitle: "SiteHeadline",
  heroSubtitle: "SiteUnderline",
  heroBadgeText: "SiteBadge",
  activeFinanceCompanyId: "SiteFinance",
} as const satisfies Record<keyof Look, string>;

type SentSwitch = { sectionKey: string; enabled: boolean; configJson?: unknown };
// Not `Rule & {...}`: the contract check cannot read an intersection.
type SentRule = { formType: FormName; createTask: boolean; notifyByEmail: boolean; notifyByWhatsApp: boolean };

/**
 * The main address as the client has it now: null when there is none, undefined when the client has no
 * answer, as once the page was left. Asks the client, not the page: after an answer from the server, a
 * handler still has the values of the press, and a new address can come in the same message as that
 * answer, before the page is drawn again.
 * https://docs.convex.dev/api/interfaces/react.Watch#localqueryresult
 */
export function useNewestAddress(orgId: Id<"organizations">) {
  const convex = useConvex();
  return (): string | null | undefined => {
    const status = convex.watchQuery(api.websites.getStatus, { orgId }).localQueryResult();
    return status && (status.primaryDomain?.domain ?? null);
  };
}

/**
 * Everything the owner is changing on the site, over the newest stored copy of it. It lives above
 * the parts, so what is not saved yet is still there after moving from one part to another. A save
 * sends the changes and nothing else: the address in particular has its own dialog and never goes along.
 */
export function useSite(orgId: Id<"organizations">, site: Site) {
  const { t } = useLanguage();
  const refusalWords = useRefusalWords();
  const saveDraft = useMutation(api.websites.saveDraft);
  const publishSite = useMutation(api.websites.publish);
  const stored = { look: storedLook(site), switches: storedSwitches(site), rules: storedRules(site) };
  const look = useEdits<Look>(stored.look);
  const switches = useEdits<Switches>(stored.switches);
  const rules = useEdits<Rules>(stored.rules);
  // Emptied before it was ever stored, a text is undefined, and Convex leaves undefined out of a call.
  // Once something is stored for it, as when its first save lands, emptying it has to be said.
  for (const key of ["heroTitle", "heroSubtitle", "heroBadgeText"] as const) {
    const emptied = Object.hasOwn(look.changed, key) && look.changed[key] === undefined;
    if (emptied && stored.look[key] !== undefined) look.change(key, "");
  }
  const newestAddress = useNewestAddress(orgId);
  const sending = useRef(false);
  const [saving, setSaving] = useState(false);

  const onOff = (on: boolean) => t(on ? "EditClashNow_on" : "EditClashNow_off");
  function lookInWords(key: keyof Look): string {
    if (key === "templateId") return t(designKey(stored.look.templateId));
    if (key === "languages") {
      const { defaultLanguage, supportedLanguages } = stored.look.languages;
      const first = t(defaultLanguage === "ar" ? "SiteArabic" : "SiteEnglish");
      return supportedLanguages.length > 1 ? `${first} (${t("SiteBothLanguages")})` : first;
    }
    // Its name is in a list this hook does not read; the field below shows it once it is taken.
    if (key === "activeFinanceCompanyId") return t(stored.look[key] ? "SiteFinanceOther" : "SiteFinanceNone");
    return stored.look[key] ?? "";
  }
  // While a save is on its way, the stored values change because of it and not because of somebody else.
  const clashes: Clash[] = saving ? [] : [
    ...look.clashes.map((key) => ({
      key,
      field: t(LOOK_LABEL[key]),
      now: lookInWords(key),
      keepMine: () => look.keepMine(key, look.values[key]),
      takeTheirs: () => look.drop(key),
    })),
    // Only the switch itself was the owner's; what else is on the row stays as the other one left it.
    ...switches.clashes.map((key) => ({
      key,
      field: t(switchLabel(key)),
      now: onOff(stored.switches[key].enabled),
      keepMine: () => switches.keepMine(key, { ...stored.switches[key], enabled: switches.values[key].enabled }),
      takeTheirs: () => switches.drop(key),
    })),
    ...rules.clashes.map((key) => ({
      key: `rule-${key}`,
      field: `${t(switchLabel(key))}: ${t("SiteTask")}`,
      now: onOff(stored.rules[key].createTask),
      keepMine: () => rules.keepMine(key, { ...stored.rules[key], createTask: rules.values[key].createTask }),
      takeTheirs: () => rules.drop(key),
    })),
  ];
  // The designs show an emptied one as an empty title or an empty shape. One never written is left out.
  const empty = { heroTitle: look.changed.heroTitle === "", heroBadgeText: look.changed.heroBadgeText === "" };

  /** Refuses what cannot be saved yet. Before the page turns busy, which would take the clashes away. */
  function checkFirst(): void {
    if (clashes.length > 0) throw new Refusal(t("SiteFixClash"));
    if (!availableDesigns(site).some(({ id }) => id === look.values.templateId)) {
      throw new Refusal(t("SiteChooseAnother"));
    }
    if (empty.heroTitle || empty.heroBadgeText) throw new Refusal(t("SiteFixEmpty"));
  }
  /** Typed here and spelled out, so scripts/contractSkew can hold every field against the server's. */
  function send(looks: Partial<Look>, sections: SentSwitch[] | undefined, routing: SentRule[] | undefined) {
    return saveDraft({
      orgId,
      templateId: looks.templateId,
      defaultLanguage: looks.languages?.defaultLanguage,
      supportedLanguages: looks.languages?.supportedLanguages,
      primaryColor: looks.primaryColor,
      secondaryColor: looks.secondaryColor,
      heroTitle: looks.heroTitle,
      heroSubtitle: looks.heroSubtitle,
      heroBadgeText: looks.heroBadgeText,
      activeFinanceCompanyId: looks.activeFinanceCompanyId,
      sections,
      routing,
    });
  }
  /** Saves the changes; throws when they were not saved. */
  async function save(): Promise<void> {
    const sent = { look: look.changed, switches: switches.changed, rules: rules.changed };
    const switched = (Object.keys(SWITCHES) as SwitchName[]).flatMap((name) => {
      const now = sent.switches[name];
      return now ? [{ sectionKey: SWITCHES[name], enabled: now.enabled, configJson: now.configJson }] : [];
    });
    const ruled = FORMS.flatMap((formType: FormName) => {
      const rule = sent.rules[formType];
      return rule ? [{ formType, ...rule }] : [];
    });
    const parts = [look, switches, rules];
    parts.forEach((part) => part.sending());
    try {
      await send(sent.look, switched.length > 0 ? switched : undefined, ruled.length > 0 ? ruled : undefined);
    } catch (error) {
      parts.forEach((part) => part.refused());
      throw error;
    }
    parts.forEach((part) => part.settle());
  }

  const dirty = look.dirty || switches.dirty || rules.dirty;
  const standing = whereItStands(site);

  /** The owner agreed to `shown`, so another main address, or one nobody knows, waits for another press. */
  function refuseIfMoved(shown: string | null): void {
    const now = newestAddress();
    if (now === shown) return;
    if (now === undefined) throw new Refusal(t("SiteTryAgain"));
    throw new Refusal(now === null ? t("SiteNeedAddress") : interpolate(t("SitePublishMoved"), { address: inText(now) }));
  }

  /** One save or publish at a time. Answers false when another one is still on its way. */
  async function alone(work: () => Promise<void>): Promise<boolean> {
    if (sending.current) return false;
    sending.current = true;
    setSaving(true);
    try {
      await work();
      return true;
    } finally {
      sending.current = false;
      setSaving(false);
    }
  }
  /** Why it failed, in this page's words where it has them. */
  function why(error: unknown): string {
    const key = reasonKey(error);
    return key ? t(key) : refusalWords(error);
  }
  /** The same without "It was not saved", for a sentence that already says what did not happen. */
  function reasonOnly(error: unknown): string {
    if (error instanceof Refusal || reasonKey(error)) return why(error);
    const reason = getLocalizedErrorMessage(error, t);
    return reason === GENERIC_ERROR_MESSAGE ? t("SiteTryAgain") : reason;
  }

  return {
    site,
    standing,
    look,
    switches,
    rules,
    clashes,
    empty,
    dirty,
    saving,
    why,
    async save(): Promise<boolean> {
      checkFirst();
      return alone(save);
    },
    /** Saves what is not saved, then publishes. A failed save, or an address that moved meanwhile, publishes nothing. */
    async publish(): Promise<boolean> {
      const saveFirst = dirty;
      const notSaved = (error: unknown): never => {
        throw new Refusal(`${t("SiteNotPublishedSave")} ${reasonOnly(error)}`);
      };
      try {
        checkFirst();
      } catch (error) {
        notSaved(error);
      }
      return alone(async () => {
        if (saveFirst) await save().catch(notSaved);
        try {
          // `standing` is of the press: what the dialog showed then.
          refuseIfMoved(standing.address);
          await publishSite({ orgId });
        } catch (error) {
          throw new Refusal(`${t(saveFirst ? "SiteNotPublishedSaved" : "SiteNotPublished")} ${reasonOnly(error)}`);
        }
      });
    },
    drop() {
      look.dropAll();
      switches.dropAll();
      rules.dropAll();
    },
  };
}
export type SiteEdits = ReturnType<typeof useSite>;
