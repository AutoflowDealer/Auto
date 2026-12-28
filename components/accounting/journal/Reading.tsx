import { skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";

/** Rows that are still coming. */
export function Reading({ label }: Readonly<{ label: string }>) {
  return (
    <div role="status" className="space-y-6 py-4">
      <span className="sr-only">{label}</span>
      {["w-2/5", "w-3/5", "w-1/2", "w-2/3"].map((width) => (
        <div key={width} aria-hidden className={cn(skeletonBar, "h-4", width)} />
      ))}
    </div>
  );
}
