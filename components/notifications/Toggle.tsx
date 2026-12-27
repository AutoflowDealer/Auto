import { useId } from "react";
import { cn } from "@/lib/utils";

/** On or off, saved at once. It shows what is stored, so a refused change leaves it as it was. */
export function Toggle({ label, note, on, disabled, busy, onChange }: Readonly<{
  label: string;
  note?: string;
  on: boolean;
  disabled?: boolean;
  /** Something is being saved: a press does nothing, and the keyboard stays here, which `disabled` would not allow. */
  busy?: boolean;
  onChange: (on: boolean) => void;
}>) {
  const id = useId();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={id}
      aria-describedby={note && `${id}-note`}
      disabled={disabled}
      aria-disabled={busy || undefined}
      onClick={() => !busy && onChange(!on)}
      className="flex min-h-11 w-full items-center justify-between gap-4 rounded-lg py-1.5 text-start aria-disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
    >
      <span className="min-w-0">
        <span id={id} className="block font-bold">
          {label}
        </span>
        {note && (
          <span id={`${id}-note`} className="block text-[0.9375rem] text-muted-foreground">
            {note}
          </span>
        )}
      </span>
      <span
        aria-hidden
        className={cn(
          "flex h-7 w-12 shrink-0 items-center rounded-full border p-0.5",
          on ? "justify-end border-transparent bg-(--show-cash)" : "justify-start border-(--show-pill) bg-(--show-page)",
        )}
      >
        <span className={cn("size-5 rounded-full", on ? "bg-(--show-page)" : "bg-muted-foreground")} />
      </span>
    </button>
  );
}
