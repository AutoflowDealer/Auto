"use client";
import { useEffect, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { findsAnything, lookedThrough, type Found, type SearchAccess } from "./searchView";

/** Typing rests this long before the server is asked. */
const REST_MS = 300;

/** What the server said for these words; `found` is null when it could not answer. */
type Answer = Readonly<{
  words: string;
  found: Found | null;
  /** What the person could search when it came. With other permissions it answers another question. */
  scope: string;
  /** The question it answered is no longer held, so the server does not keep it up to date. */
  old?: true;
}>;
export type Finding = Readonly<{ words: string; found: Found }>;
export type Searching =
  | { state: "nothingTyped" }
  | { state: "tooLittle" }
  /** `before` is the last answer. It is for other words, or was asked for earlier, and must be shown as such. */
  | { state: "searching"; words: string; before: Finding | null }
  | { state: "failed" }
  | ({ state: "answered" } & Finding);

/**
 * What is typed, and what the server found for exactly that.
 *
 * `reading` holds the question to the server and shows nothing itself. It has its own
 * boundary: `useQuery` throws a failed query while rendering, and that must not take the
 * box, or the page behind the window, down with it.
 */
export function useFound(orgId: Id<"organizations">, access: SearchAccess | null) {
  const [typed, setTyped] = useState("");
  const [asked, setAsked] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [attempt, setAttempt] = useState(0);
  const words = typed.trim();

  useEffect(() => {
    const timer = setTimeout(() => setAsked(words), REST_MS);
    return () => clearTimeout(timer);
  }, [words]);

  function type(text: string) {
    setTyped(text);
    if (text.trim()) return;
    setAsked("");
    setAnswer(null);
  }
  function retry() {
    setAnswer(null);
    setAttempt((count) => count + 1);
  }
  function searchNow() {
    setAsked(words);
    if (answer?.words === words && !answer.found) retry();
  }

  const scope = access ? Object.entries(access).filter(([, may]) => may).join() : "";
  const worthAsking = access !== null && findsAnything(lookedThrough(asked, access));
  // Going back to earlier words asks again. Until that is answered, the earlier answer is only what came before.
  useEffect(() => () => setAnswer((last) => last && { ...last, old: true }), [asked, attempt, worthAsking]);
  const reading: ReactNode = asked && worthAsking && (
    <MoneySurfaceErrorBoundary
      key={`${attempt}:${asked}`}
      fallback={<CouldNotRead words={asked} scope={scope} onAnswer={setAnswer} />}
    >
      <ReadSearch orgId={orgId} words={asked} scope={scope} onAnswer={setAnswer} />
    </MoneySurfaceErrorBoundary>
  );

  return { typed, type, retry, searchNow, reading, searching: whereItStands(words, access, scope, answer) };
}

function whereItStands(words: string, access: SearchAccess | null, scope: string, answer: Answer | null): Searching {
  if (!words) return { state: "nothingTyped" };
  if (access && !findsAnything(lookedThrough(words, access))) return { state: "tooLittle" };
  const before = answer?.found ? { words: answer.words, found: answer.found } : null;
  if (!access || answer?.words !== words || answer.scope !== scope || answer.old) return { state: "searching", words, before };
  return before ? { state: "answered", ...before } : { state: "failed" };
}

type Reading = Readonly<{ words: string; scope: string; onAnswer: (answer: Answer) => void }>;

function ReadSearch({ orgId, words, scope, onAnswer }: Reading & Readonly<{ orgId: Id<"organizations"> }>) {
  const found = useQuery(api.search.globalSearch, { orgId, query: words });
  useEffect(() => {
    if (found !== undefined) onAnswer({ words, scope, found });
  }, [found, words, scope, onAnswer]);
  return null;
}

function CouldNotRead({ words, scope, onAnswer }: Reading) {
  useEffect(() => onAnswer({ words, scope, found: null }), [words, scope, onAnswer]);
  return null;
}
