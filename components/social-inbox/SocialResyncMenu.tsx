import { RefreshCw } from "lucide-react";
import { outlineButton } from "@/components/page-kit/styles";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { useSocialResync } from "./useSocialResync";

type Resync = ReturnType<typeof useSocialResync>;
const BUSY = { names: "ResyncingNames", vehicles: "ResyncingVehicleLinks" } as const;

// Manager-only (approve:requests) "Resync" menu in the page's head: one
// trigger, two named repairs. align="end" follows the trigger's own edge, so
// the menu opens inward in both LTR and RTL and stays on screen on a phone.
export function SocialResyncMenu({ q }: Readonly<{ q: { t: (key: string) => string; resync: Resync; isManager: boolean } }>) {
  const { t, resync } = q;
  if (!q.isManager) return null;
  const busy = resync.resyncing;
  const repairs = [
    ["names", resync.names, "ResyncContactNames"],
    ["vehicles", resync.vehicles, "ResyncVehicleLinks"],
  ] as const;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          data-testid="social-resync-menu"
          disabled={busy !== null}
          className={cn(outlineButton, "gap-2 px-4 disabled:opacity-60")}
        >
          <RefreshCw aria-hidden className={cn("size-4", busy && "animate-spin motion-reduce:animate-none")} />
          {t(busy ? BUSY[busy] : "ResyncMaintenance")}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-1.5rem)]">
        {repairs.map(([name, run, label]) => (
          <DropdownMenuItem key={name} data-testid={`social-resync-${name}`} onClick={() => void run()} className="min-h-11">
            <span className="flex flex-col gap-0.5">
              <span className="font-bold">{t(label)}</span>
              <span className="text-sm text-muted-foreground">{t(`${label}Hint`)}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
