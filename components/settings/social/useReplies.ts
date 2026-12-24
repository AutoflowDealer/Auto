import { useLanguage } from "@/components/providers/LanguageProvider";
import { useDirectChange } from "@/components/settings/settingsChange";
import type { Platform } from "@/components/social-inbox/conversation";
import {
  LANGUAGES,
  REPLY_WORDS,
  smartFields,
  withTexts,
  type Account,
  type ByKind,
  type ReplyLanguage,
  type ReplyText,
  type SmartField,
  type SmartReplies,
} from "./socialFacts";
import { useDraft } from "./useDraft";
import type { SocialServer } from "./useSocialServer";

type Money = Pick<SmartReplies, "mode" | "percent" | "companyId">;

/**
 * The smart replies of both accounts: one stored group, so one change at a time. A switch sends what
 * is stored, never what is half written; saving a row sends that row's fields and no other's.
 */
export function useSmartReplies(stored: SmartReplies, server: SocialServer) {
  const { t } = useLanguage();
  const { busy, run } = useDirectChange();
  const draft = useDraft<SmartField>(smartFields(stored), busy);

  function changedTexts(fields: readonly SmartField[]): Partial<Record<ReplyLanguage, string>> {
    const texts: Partial<Record<ReplyLanguage, string>> = {};
    for (const language of LANGUAGES) {
      const changes: Partial<Record<ReplyText, string>> = {};
      for (const reply of Object.keys(REPLY_WORDS) as ReplyText[]) {
        const field = `${language}.${reply}` as const;
        if (fields.includes(field) && draft.isChanged(field)) changes[reply] = draft.value(field);
      }
      if (Object.keys(changes).length > 0) texts[language] = withTexts(stored.texts[language], changes);
    }
    return texts;
  }

  return {
    stored,
    draft,
    busy,
    flip: (platform: Platform, kind: keyof ByKind, on: boolean) =>
      run(() => server.smart({ ...stored, [platform]: { ...stored[platform], [kind]: on } }), t("SetSocSaved")),
    /** `money` is given only when one of its three was changed: they go together. */
    save: async (fields: readonly SmartField[], money?: Money) => {
      const visibility = fields.includes("visibility") ? (draft.value("visibility") === "dm" ? "dm" : "public") : stored.visibility;
      const saved = await run(() => server.smart({ ...stored, ...money, visibility }, changedTexts(fields)), t("SetSocSaved"));
      if (saved) draft.forget(fields);
    },
  };
}
export type SmartGroup = ReturnType<typeof useSmartReplies>;

export type ReadyField = "messages" | "afterNumber";
export const READY_FIELDS: readonly ReadyField[] = ["messages", "afterNumber"];
/** The server takes no more (`setInstagramAutoReplyConfig`, `setFacebookAutoReplyConfig`). */
export const MOST_READY = 5;

/** The ready replies of one account: their texts are kept as one list, so they change as one. */
export function useReadyReplies({ platform, ready }: Account, server: SocialServer) {
  const { t } = useLanguage();
  const { busy, run } = useDirectChange();
  const draft = useDraft<ReadyField>({ messages: JSON.stringify(ready.messages), afterNumber: ready.afterNumber ?? "" }, busy);
  const written: string[] = JSON.parse(draft.value("messages"));

  return {
    platform,
    stored: ready,
    draft,
    busy,
    /** The texts as they are being written: one empty place when there is none. */
    texts: written.length > 0 ? written : [""],
    write: (texts: readonly string[]) => draft.set("messages", JSON.stringify(texts.length === 1 && !texts[0] ? [] : texts)),
    flip: (kind: keyof ByKind, on: boolean) => run(() => server.ready(platform, { ...ready, [kind]: on }), t("SetSocSaved")),
    /** What would be saved: empty places are not replies. */
    wanted: () => written.map((text) => text.trim()).filter(Boolean),
    save: async (messages: readonly string[]) => {
      const afterNumber = draft.value("afterNumber").trim() || undefined;
      const saved = await run(() => server.ready(platform, { ...ready, messages, afterNumber }), t("SetSocSaved"));
      if (saved) draft.forget(READY_FIELDS);
    },
  };
}
export type ReadyGroup = ReturnType<typeof useReadyReplies>;
