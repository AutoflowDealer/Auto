import { interpolate } from "@/lib/i18n/interpolate";
import { leadDate } from "./leadDates";
import { leadSource } from "./leadDisplay";
import type { LeadMessages, LeadSaid } from "./useLeadReads";

/** What the customer wrote, in their own words. The newest is first, and those that wait for an answer say so. */
export function CustomerMessageList({ data, said }: Readonly<{ data: LeadMessages; said: LeadSaid }>) {
  const { t, locale } = said;
  const older = data.total - data.messages.length;
  return (
    <>
      <ul className="space-y-2.5">
        {data.messages.map((message) => (
          <li key={message.id} className="w-fit max-w-full rounded-[18px] bg-(--show-panel) px-4 py-2.5 @min-[640px]:max-w-[80%]">
            <p dir="auto" className="whitespace-pre-wrap">
              {message.text}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {leadSource(message.platform === "instagram" ? "Instagram" : "Facebook", locale)} · {t(message.kind === "dm" ? "ProspectPrivate" : "ProspectComment")}{" "}
              · {leadDate(message.createdAt, locale, true)}
              {message.waiting ? (
                <b className="text-(--show-accent-text)"> · {t("ProspectStillWaits")}</b>
              ) : (
                message.manualRepliedAt && <> · {t("ProspectAnswered")}</>
              )}
            </p>
          </li>
        ))}
      </ul>
      {older > 0 && <p className="text-muted-foreground">{interpolate(t("ProspectOlderMessages"), { n: data.messages.length, total: data.total })}</p>}
    </>
  );
}
