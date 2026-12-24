"use client";
import { useEffect } from "react";
import { useQuery } from "convex/react";
import { Sparkles } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { hasRoom, replyKey, type Replies, type ReplyDraft, type ReplyTarget } from "./useReplies";

type Suggested = { status: "pending" | "ready" | "needs_person" | "failed"; text?: string | null } | null | undefined;

const readyText = (suggested: Suggested) =>
  suggested?.status === "ready" && suggested.text?.trim() ? suggested.text : null;

function noteFor(draft: ReplyDraft, suggested: Suggested): string {
  const { asked, asking, askFailed, origin, text } = draft;
  if (asking || (asked && (suggested === undefined || suggested?.status === "pending"))) return "SocSuggestWriting";
  if (askFailed) return "SocSuggestFailed";
  if (asked?.outcome === "held" && text.trim()) return "SocSuggestHeld";
  if (origin && text === origin.inserted) return "SocSuggestReady";
  if (!hasRoom(draft)) return "SocSuggestClear";
  if (!asked || asked.outcome) return "SocSuggestNote";
  // A suggestion this dealership cannot read, or one with no words in it, did not work.
  return suggested?.status === "needs_person" ? "SocSuggestPerson" : "SocSuggestFailed";
}

function Suggestion({ orgId, target, replies }: SuggestionProps) {
  const { t } = useLanguage();
  const key = replyKey(target.conversation, target.eventId);
  const draft = replies.of(key);
  const draftId = draft.asked?.draftId;
  const availability = useQuery(api.aiDrafts.getAvailability, { orgId });
  const enabled = availability?.enabled === true;
  const suggested = useQuery(api.aiDrafts.getDraft, enabled && draftId ? { orgId, draftId } : "skip");
  const ready = readyText(suggested);
  const { arrived } = replies;
  useEffect(() => {
    if (draftId && ready !== null) arrived(key, draftId, ready);
  }, [arrived, key, draftId, ready]);
  if (!enabled) return null;

  const note = noteFor(draft, suggested);
  const writing = note === "SocSuggestWriting";
  function suggest() {
    if (draft.asked?.outcome === "held" && draftId && ready !== null) replies.putHeldIn(key, draftId, ready);
    else void replies.suggest(target);
  }
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <button
        type="button"
        disabled={writing || draft.sending || !hasRoom(draft)}
        aria-busy={writing}
        onClick={suggest}
        className={cn(outlineButton, "gap-2 px-4 disabled:opacity-50")}
      >
        <Sparkles aria-hidden className="size-4 shrink-0" />
        {t(draft.origin ? "SocSuggestAgain" : "SocSuggest")}
      </button>
      {/* Always here while suggestions are on, so that each change of it is read out. */}
      <p role="status" className="min-w-0 flex-[1_1_12rem] text-[0.9375rem] text-muted-foreground">
        {t(note)}
      </p>
    </div>
  );
}

type SuggestionProps = Readonly<{ orgId: Id<"organizations">; target: ReplyTarget; replies: Replies }>;

/** Writes a reply into the box when asked. When it fails, the box itself keeps working. */
export function ReplySuggestion(props: SuggestionProps) {
  const { t } = useLanguage();
  return (
    <MoneySurfaceErrorBoundary
      fallback={<p role="status" className="mt-2 text-[0.9375rem] text-muted-foreground">{t("SocSuggestOff")}</p>}
    >
      <Suggestion {...props} />
    </MoneySurfaceErrorBoundary>
  );
}
