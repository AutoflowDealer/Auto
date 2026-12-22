import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { requestedSaleType } from "@/components/dashboard/showroom/links";

type SaleType = NonNullable<ReturnType<typeof requestedSaleType>>;

/**
 * Answers `/sales?new=cash|installment` (the dashboard's New sale) once: `open`
 * runs during the render in which `ready` first holds, and the parameter then
 * leaves the address, so closing the wizard or coming back to the page never
 * opens it again. An unknown type opens nothing.
 */
export function useNewSaleLink({ orgId, ready, open }: {
  orgId: string | null | undefined;
  /** Whether everything `open` decides on has loaded. */
  ready: boolean;
  open: (type: SaleType) => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get("new");
  const [answered, setAnswered] = useState<string | null>(null);
  if (requested !== answered && (requested === null || ready)) {
    setAnswered(requested);
    const type = requestedSaleType(requested);
    if (type) open(type);
  }
  useEffect(() => {
    if (requested === null || requested !== answered || !orgId) return;
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete("new");
    const query = rest.toString();
    router.replace(`/${orgId}/sales${query ? `?${query}` : ""}`, { scroll: false });
  }, [answered, orgId, requested, router, searchParams]);
}
