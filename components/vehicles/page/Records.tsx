import { Fragment, type ReactNode } from "react";

/** One kind of record inside an opened row: its name, what can be added to it, and what is in it. */
export function Records({ title, action, empty, note, children }: Readonly<{
  title: string;
  action?: ReactNode;
  /** Said when the server answered that there are none. */
  empty?: string;
  /** Said when some of them may be missing. Then nothing says that there are none. */
  note?: string | false;
  children?: ReactNode;
}>) {
  return (
    <section>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h3 className="font-extrabold">{title}</h3>
        {action}
      </div>
      {empty && !note ? <p className="text-muted-foreground">{empty}</p> : children}
      {note && <p className="border-t py-3 text-muted-foreground">{note}</p>}
    </section>
  );
}

export const RecordList = ({ children }: Readonly<{ children: ReactNode }>) => <ul className="divide-y">{children}</ul>;

/** One record: what it is, a quiet line about it, and what can be done with it. */
export function Record({ title, side, about, children }: Readonly<{
  title: ReactNode;
  /** A state or an amount, at the end of the line. */
  side?: ReactNode;
  about?: readonly (string | null | undefined | false)[];
  children?: ReactNode;
}>) {
  const said = (about ?? []).filter((part): part is string => Boolean(part));
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="min-w-0 font-bold">{title}</p>
        {side && <p className="font-bold">{side}</p>}
      </div>
      {said.length > 0 && (
        <p className="text-[0.9375rem] text-muted-foreground">
          {said.map((part, index) => (
            <Fragment key={part}>
              {index > 0 && " · "}
              <bdi>{part}</bdi>
            </Fragment>
          ))}
        </p>
      )}
      {children}
    </li>
  );
}
