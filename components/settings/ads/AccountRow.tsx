import { useLanguage } from "@/components/providers/LanguageProvider";
import { withValues } from "@/components/page-kit/StatusPanel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { sharesName, useAdsWords } from "./adsWords";
import type { Connection } from "./useConnection";

const TONES = {
  good: "text-[#2c664c] dark:text-[#93d3b2]",
  quiet: "text-muted-foreground",
  warning: "text-(--show-amber-text)",
  bad: "text-(--show-accent-text)",
  unknown: "text-muted-foreground",
} as const;
export type StatusTone = keyof typeof TONES;

/** One short state, with a mark before it: a dot, or an empty ring for what we do not know. */
export function Status({ tone, text }: Readonly<{ tone: StatusTone; text: string }>) {
  return (
    <p className={cn("mt-0.5 flex items-center gap-2 text-[0.9375rem] font-semibold", TONES[tone])}>
      <span
        aria-hidden
        className={cn("size-2 shrink-0 rounded-full", tone === "unknown" ? "size-3 border-[1.5px] border-dashed border-current" : "bg-current")}
      />
      {text}
    </p>
  );
}

type Account = Connection["accounts"][number];

/** One chosen ad account. Until its spending was read it says so: no figure and no time stand in for it. */
export function AccountRow({ account, all, connection, now }: Readonly<{
  account: Account;
  all: readonly Account[];
  /** The whole connection's state, which goes before the account's own. */
  connection: Connection["status"];
  now: number;
}>) {
  const { t } = useLanguage();
  const words = useAdsWords();
  const read = account.lastSpendSyncAt === null ? null : interpolate(t("SetAdsRead"), { day: words.day(account.lastSpendSyncAt, now) });
  const unseen = connection === "healthy" && account.status === "lost";
  const trouble = troubleOf(connection, account.status);
  const state: Readonly<{ tone: StatusTone; text: string }> = trouble
    ? { tone: trouble.tone, text: t(trouble.word) }
    : { tone: read ? "good" : "quiet", text: read ?? t("SetAdsNotRead") };
  return (
    <li className="border-b py-4 [overflow-wrap:anywhere]">
      <p className="text-[1.0625rem] font-bold">
        <bdi>{account.name}</bdi>
      </p>
      <p className={quietLine}>
        {words.currency(account.currency)}
        {sharesName(account, all) && <> · {withValues(t("SetAdsNumber"), { id: account.accountId })}</>}
      </p>
      <Status {...state} />
      {trouble && read && <p className={quietLine}>{read}</p>}
      {unseen && <p className={quietLine}>{t("SetAdsUnseenNote")}</p>}
    </li>
  );
}

const quietLine = "text-[0.9375rem] text-muted-foreground";

function troubleOf(connection: Connection["status"], account: Account["status"]) {
  if (connection === "lost") return { tone: "bad", word: "SetAdsStopped" } as const;
  if (connection === "failed") return { tone: "unknown", word: "SetAdsUnchecked" } as const;
  if (account === "lost") return { tone: "warning", word: "SetAdsUnseen" } as const;
  if (account === "failed") return { tone: "warning", word: "SetAdsAccountFailed" } as const;
  return null;
}
