"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { outlineButton } from "@/components/page-kit/styles";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { refusalOf, type Refusal } from "./refusals";

type Review = readonly (readonly [label: string, value: string])[];
export type PreparedAnswer = Readonly<{ review: Review; send: () => Promise<unknown> }>;

/**
 * The dialog that sends one answer: who and what it is about, its fields, and why nothing was sent.
 * What was typed stays until it is sent or closed.
 */
export function AnswerDialog({ title, about, note, ok, block, advisory, prepare, needsReview, reviewScope, done, onClose, children }: Readonly<{
  title: string;
  about: readonly (readonly [term: string, value: ReactNode])[];
  note: string;
  ok: string;
  /** What changed since it opened that now stands in the way. */
  block: Refusal | null;
  advisory?: { text: string; showOptions: () => void };
  /** Read current data on both steps. Only the final confirmation may run the mutation. */
  prepare: () => PreparedAnswer | null;
  needsReview: boolean;
  reviewScope?: boolean;
  done: string;
  onClose: () => void;
  children: ReactNode;
}>) {
  const { t } = useLanguage();
  const [refused, setRefused] = useState<{ why: Refusal } | null>(null);
  const [confirmed, setConfirmed] = useState<{ rows: Review; scope?: boolean } | null>(null);
  if (confirmed && confirmed.scope !== reviewScope) setConfirmed(null);
  const review = confirmed?.rows;
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (review) reviewHeading.current?.focus();
  }, [review]);
  const [sending, setSending] = useState(false);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const reason = useRef<HTMLParagraphElement>(null);
  // Sending switched the fields off, and the keyboard with them: it goes on from the reason.
  useEffect(() => {
    if (refused && !sending) reason.current?.focus();
  }, [refused, sending]);

  async function finish(send: PreparedAnswer["send"]): Promise<boolean> {
    try {
      await send();
      toast.success(done);
      return true;
    } catch (error) {
      reportWidgetError("market-answer", new Error("Market answer failed"));
      setConfirmed(null);
      setRefused({ why: refusalOf(error) });
      return false;
    }
  }
  // Nothing is awaited between the checks and the sending, so what was checked is what is sent.
  async function submit(): Promise<boolean> {
    // A second press waits for the first one's answer.
    if (inFlight.current) return inFlight.current;
    setRefused(null);
    if (block || advisory) {
      reason.current?.focus();
      return false;
    }
    const answer = prepare();
    if (!answer) {
      setConfirmed(null);
      return false;
    }
    if (needsReview && (!review || JSON.stringify(review) !== JSON.stringify(answer.review))) {
      setConfirmed({ rows: answer.review, scope: reviewScope });
      return false;
    }
    setSending(true);
    inFlight.current = finish(answer.send);
    try {
      return await inFlight.current;
    } finally {
      inFlight.current = null;
      setSending(false);
    }
  }

  // Our own answer can reach the list before the server confirms it: that is not a colleague's.
  const paused = !sending && Boolean(block || advisory);
  const why = sending ? null : block ?? refused?.why;
  const pauseMessage = paused ? advisory?.text : null;
  const message = why ? t(why) : pauseMessage;
  return (
    <WorkDialog
      title={title}
      about={
        <dl className="grid gap-1">
          {about.map(([term, value]) => (
            <div key={term} className="flex flex-wrap gap-x-2">
              <dt className="text-muted-foreground">{term}</dt>
              <dd className="min-w-0 font-bold"><bdi>{value}</bdi></dd>
            </div>
          ))}
        </dl>
      }
      note={note}
      ok={needsReview && !review ? t("SoukReview") : ok}
      onSubmit={paused ? undefined : submit}
      onClose={onClose}
    >
      {!paused && review && (
        <div className="grid min-w-0 gap-3 sm:col-span-full">
          <h3 tabIndex={-1} ref={reviewHeading} className="font-extrabold">{t("SoukReview")}</h3>
          <dl className="grid gap-2">
            {review.map(([label, value]) => (
              <div key={label} className="flex min-w-0 flex-wrap justify-between gap-x-3 border-b pb-2">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 whitespace-pre-wrap font-bold"><bdi>{value}</bdi></dd>
              </div>
            ))}
          </dl>
          <button type="button" className={outlineButton} onClick={() => setConfirmed(null)}>{t("SoukEditAnswer")}</button>
        </div>
      )}
      {!paused && !review && children}
      {message && (
        <p ref={reason} role="alert" tabIndex={-1} className="font-bold text-(--show-accent-text) outline-none sm:col-span-full">
          {message}
        </p>
      )}
      {paused && (
        <div className="mt-4 flex flex-wrap gap-3">
          {!block && advisory && (
            <button type="button" className={outlineButton} onClick={advisory.showOptions}>{t("SoukShowReplies")}</button>
          )}
          <button type="button" className={outlineButton} onClick={onClose}>{t("WorkBack")}</button>
        </div>
      )}
    </WorkDialog>
  );
}

/** Something to know before writing, that does not stop the answer. */
export function DialogNote({ children }: Readonly<{ children: ReactNode }>) {
  return <p className="font-bold text-(--show-amber-text) sm:col-span-full">{children}</p>;
}
