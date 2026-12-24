"use client";
import { useEffect, useRef, type ReactNode } from "react";

/** The fields of a dialog that asks for something: it opens with the keyboard on the first one, not on its close button. */
export function FirstField({ children }: Readonly<{ children: ReactNode }>) {
  const fields = useRef<HTMLDivElement>(null);
  // After the dialog has noted what opened it, which it does as it takes the keyboard.
  useEffect(() => {
    const frame = requestAnimationFrame(() => fields.current?.querySelector<HTMLElement>("input, select, textarea")?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <div ref={fields} className="contents">
      {children}
    </div>
  );
}
