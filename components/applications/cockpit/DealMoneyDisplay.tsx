import type { ReactNode } from "react";
import { Amount as Money, Row, rowLine } from "./SectionRows";

export { Money };

/**
 * One fact as a row, inside a `<dl>`. `value` is already formatted; `null` renders the unavailable state rather
 * than a zero, because every figure here is either on the server's record or it is not.
 */
export function MoneyFact({
  label,
  value,
  unavailableKey = "NotRecorded",
  note,
  action,
  t,
}: Readonly<{
  label: string;
  value: string | null;
  /** What a `null` value means here — "never recorded" by default. */
  unavailableKey?: string;
  note?: ReactNode;
  /** Something to press or read about this fact, on its own line under it. */
  action?: ReactNode;
  t: (key: string) => string;
}>) {
  const row = (
    <Row label={label} note={note}>
      {value === null ? t(unavailableKey) : <Money>{value}</Money>}
    </Row>
  );
  if (!action) return row;
  return (
    <>
      {row}
      <div className={rowLine}>
        <dt className="sr-only">{label}</dt>
        <dd>{action}</dd>
      </div>
    </>
  );
}
