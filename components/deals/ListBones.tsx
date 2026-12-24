import { panel, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";

/** The shape of a list while its first rows load. It counts nothing. */
export function ListBones({ loading, withPanel = false }: Readonly<{ loading: string; withPanel?: boolean }>) {
  return (
    <div className="space-y-6">
      <p role="status" className="sr-only">
        {loading}
      </p>
      {withPanel && (
        <div aria-hidden className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
          <div className={cn(skeletonBar, "h-5 w-1/3")} />
          <div className={cn(skeletonBar, "h-9 w-4/5")} />
          <div className={cn(skeletonBar, "h-16 w-full rounded-[18px]")} />
        </div>
      )}
      <div aria-hidden>
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex items-center gap-5 border-b py-4">
            <div className={cn(skeletonBar, "h-9 w-16 rounded-lg")} />
            <div className="flex-1 space-y-2">
              <div className={cn(skeletonBar, "h-5 w-1/2")} />
              <div className={cn(skeletonBar, "h-4 w-1/3")} />
            </div>
            <div className={cn(skeletonBar, "h-5 w-20")} />
          </div>
        ))}
      </div>
    </div>
  );
}
