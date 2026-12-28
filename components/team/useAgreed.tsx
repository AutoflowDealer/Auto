"use client";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * A stored value a dialog is about to replace. The server takes no "it was X when I looked", so the
 * comparison is made here, on the press and with nothing awaited before the change is sent. What
 * arrives while the answer is awaited is kept too, so that it can be told afterwards.
 */
export function useAgreed<Value extends string | number>(live: Value) {
  const [opened] = useState(live);
  const [sending, setSending] = useState(false);
  const [stops, setStops] = useState(0);
  const now = useRef(live);
  const agreed = useRef(live);
  const meanwhile = useRef<Value[]>([]);
  useLayoutEffect(() => {
    now.current = live;
    meanwhile.current.push(live);
  }, [live]);

  return {
    /** Someone else changed it since the dialog opened. */
    changed: !sending && live !== opened,
    /** How often a press was stopped, for the note to take the keyboard. */
    stops,
    /** Whether the stored value is still the one on screen at the last press. If not, this press only shows it. */
    stillAgreed(): boolean {
      if (now.current === agreed.current) return true;
      agreed.current = now.current;
      setStops((count) => count + 1);
      return false;
    },
    /** Sends `wanted`; answers whether another value went by meanwhile. */
    async send(wanted: Value, change: () => Promise<unknown>): Promise<boolean> {
      const before = now.current;
      meanwhile.current = [];
      setSending(true);
      try {
        await change();
      } catch (error) {
        setSending(false);
        throw error;
      }
      return meanwhile.current.some((value) => value !== wanted && value !== before);
    },
    current: () => now.current,
  };
}

/** Says that the value changed under the dialog. After a stopped press the keyboard goes on from here. */
export function ChangedElsewhere({ stops, children }: Readonly<{ stops: number; children: ReactNode }>) {
  const note = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (stops > 0) note.current?.focus();
  }, [stops]);
  return (
    <p ref={note} role="alert" tabIndex={-1} className="font-bold text-(--show-amber-text) outline-none sm:col-span-full">
      {children}
    </p>
  );
}
