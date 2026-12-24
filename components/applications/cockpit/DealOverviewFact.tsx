import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { Amount, Row } from "./SectionRows";

/** What a figure is to the dealership. Only a loss is coloured; the label says the rest. */
export type FactTone = "in" | "out" | "dealer" | "profit" | "loss";

/** One served figure as a row. A `null` figure is a dash with the reason under the label, never a zero. */
export function Fact({
  label,
  value,
  note,
  emphasis,
  tone,
  testId,
}: Readonly<{
  label: string;
  /** Already formatted; `null` renders a dash and the note says why. */
  value: string | null;
  /** Text, or text with an isolated figure in it (SCRUM-1068: the set-off amount). */
  note?: ReactNode;
  emphasis?: boolean;
  tone?: FactTone;
  testId: string;
}>) {
  return (
    <Row label={label} note={note} strong={emphasis} testId={testId}>
      {value === null ? (
        "—"
      ) : (
        <span className={cn(tone === "loss" && "text-profit-negative")} data-tone={tone}>
          <Amount>{value}</Amount>
        </span>
      )}
    </Row>
  );
}
