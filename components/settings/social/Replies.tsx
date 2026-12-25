"use client";
import type { ReactNode } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { usePlatformName } from "@/components/social-inbox/AccountsCheck";
import { ChoiceField } from "@/components/tasks/TaskFields";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { firstPayment, instalmentFields, InstalmentRow } from "./InstalmentRow";
import { ReadyRow } from "./ReadyRow";
import { Choices, ClashNote, Question, SaveRow } from "./ReplyFields";
import { LANGUAGES, type ReplyText, type SmartField } from "./socialFacts";
import { exampleOf, useReplyReads, type Example } from "./useExamples";
import { READY_FIELDS, type ReadyGroup, type SmartGroup } from "./useReplies";

export const REPLIES_ID = "replies";

const CAR = ["priceAvailable", "availableYes", "availableSold", "availableUnclear", "vehicleInfo"] as const;
const WELCOME = ["greeting", "location", "locationFallback"] as const;
const fieldsOf = (replies: readonly ReplyText[]): SmartField[] =>
  replies.flatMap((reply) => LANGUAGES.map((language) => `${language}.${reply}` as const));

function TextsRow({ name, replies, smart, example }: Readonly<{
  name: string;
  replies: readonly ReplyText[];
  smart: SmartGroup;
  example: Example;
}>) {
  const fields = fieldsOf(replies);
  return (
    <>
      {replies.map((reply) => (
        <Question key={reply} reply={reply} draft={smart.draft} example={example} />
      ))}
      <SaveRow name={name} draft={smart.draft} fields={fields} onSave={() => void smart.save(fields)} />
    </>
  );
}

function WhereRow({ smart }: Readonly<{ smart: SmartGroup }>) {
  const { t } = useLanguage();
  const { draft } = smart;
  const where = draft.value("visibility") === "dm" ? "dm" : "public";
  return (
    <>
      <Choices locked={draft.locked}>
        <ChoiceField
          label={t("SetSocWhereAsk")}
          value={where}
          onChange={(next) => draft.set("visibility", next)}
          options={[
            ["dm", t("SetSocWhere_dm")],
            ["public", t("SetSocWhere_public")],
          ]}
        />
      </Choices>
      <ClashNote draft={draft} field="visibility" says={t(`SetSocWhere_${draft.stored.visibility}`)} />
      {where === "public" && <p className="font-bold">{t("SetSocWherePublic")}</p>}
      <p className="text-muted-foreground">{t("SetSocWhereNote")}</p>
      <SaveRow name={t("SetSocRowWhere")} draft={draft} fields={["visibility"]} onSave={() => void smart.save(["visibility"])} />
    </>
  );
}

/** Every text and choice behind the replies. Each row is saved by itself; a closed one keeps what was typed. */
export function Replies({ orgId, smart, ready }: Readonly<{
  orgId: Id<"organizations">;
  smart: SmartGroup;
  /** Of the connected accounts. */
  ready: readonly ReadyGroup[];
}>) {
  const { t, locale } = useLanguage();
  const platformName = usePlatformName();
  const { companies, settings } = useReplyReads(orgId);
  const { draft, stored } = smart;
  const company = companies.data?.find((one) => one._id === draft.value("companyId")) ?? null;
  const example = exampleOf(settings, { percent: firstPayment(smart), company }, (language, reply) => draft.value(`${language}.${reply}`));

  const own = (replies: readonly ReplyText[]) => {
    const count = fieldsOf(replies).filter((field) => draft.stored[field]).length;
    return count === 0 ? t("SetSocOwn_none") : counted({ t, locale }, "SetSocOwn", count);
  };
  const summary = (unsaved: boolean, stands: ReactNode) =>
    unsaved ? <span className="font-bold text-(--show-accent-text)">{t("SetSocUnsaved")}</span> : stands;
  const smartSummary = (fields: readonly SmartField[], stands: ReactNode) => summary(draft.changed(fields).length > 0, stands);

  return (
    <section id={REPLIES_ID} aria-labelledby={`${REPLIES_ID}-title`} className="scroll-mt-6">
      <h2 id={`${REPLIES_ID}-title`} className="text-[1.3125rem] font-extrabold">
        {t("SetSocSay")}
      </h2>
      <p className="text-muted-foreground">{t("SetSocSayNote")}</p>
      <h3 className="mt-4 text-[1.0625rem] font-extrabold">{t("SetSocSmart")}</h3>
      <p className="mb-2 text-[0.9375rem] text-muted-foreground">{t("SetSocSayLanguage")}</p>
      <ClosedRows>
        <ClosedRow keepOnceOpened title={t("SetSocRowCar")} summary={smartSummary(fieldsOf(CAR), own(CAR))}>
          <TextsRow name={t("SetSocRowCar")} replies={CAR} smart={smart} example={example} />
        </ClosedRow>
        <ClosedRow keepOnceOpened title={t("SetSocRowWelcome")} summary={smartSummary(fieldsOf(WELCOME), own(WELCOME))}>
          <TextsRow name={t("SetSocRowWelcome")} replies={WELCOME} smart={smart} example={example} />
        </ClosedRow>
        <ClosedRow keepOnceOpened title={t("SetSocRowMoney")} summary={smartSummary(instalmentFields(draft), t(`SetSocMoneySum_${stored.mode}`))}>
          <InstalmentRow orgId={orgId} smart={smart} companies={companies} example={example} />
        </ClosedRow>
        <ClosedRow keepOnceOpened title={t("SetSocRowWhere")} summary={smartSummary(["visibility"], t(`SetSocWhere_${stored.visibility}`))}>
          <WhereRow smart={smart} />
        </ClosedRow>
      </ClosedRows>
      <h3 className="mb-2 mt-6 text-[1.0625rem] font-extrabold">{t("SetSocReady")}</h3>
      <ClosedRows>
        {ready.map((group) => {
          const count = group.stored.messages.length;
          return (
            <ClosedRow
              key={group.platform}
              keepOnceOpened
              title={interpolate(t("SetSocRowReady"), { platform: platformName(group.platform) })}
              summary={summary(
                group.draft.changed(READY_FIELDS).length > 0,
                count === 0 ? t("SetSocReadySum_none") : counted({ t, locale }, "SetSocReadySum", count),
              )}
            >
              <ReadyRow ready={group} />
            </ClosedRow>
          );
        })}
      </ClosedRows>
    </section>
  );
}
