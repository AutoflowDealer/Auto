import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { requestedNewSale } from "@/components/dashboard/showroom/links";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";

type RequestedPayment = NonNullable<ReturnType<typeof requestedNewSale>>["payment"];

/**
 * Answers `/sales?new=sale|cash|installment` (the dashboard's New sale) once:
 * `open` runs during the render in which `ready` first holds, and the parameter
 * then leaves the address, so closing the wizard or coming back to the page never
 * opens it again. An unknown value opens nothing, and neither does any value for
 * someone who may not record a sale.
 */
export function useNewSaleLink({ orgId, ready, open }: {
  orgId: string | null | undefined;
  /** Whether everything `open` decides on has loaded. */
  ready: boolean;
  /** `payment` is the way to pay the address names, or null. */
  open: (payment: RequestedPayment) => void;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requested = searchParams.get("new");
  const [answered, setAnswered] = useState<string | null>(null);
  // The server refuses the sale itself; this keeps a shared link from opening a form that cannot be saved.
  const { hasPermission, isOwner, isLoading } = usePermissions();
  if (requested !== answered && (requested === null || (ready && !isLoading))) {
    setAnswered(requested);
    const sale = requestedNewSale(requested);
    if (sale && (isOwner || hasPermission(PERMISSIONS.CREATE_SALES))) open(sale.payment);
  }
  useEffect(() => {
    if (requested === null || requested !== answered || !orgId) return;
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete("new");
    const query = rest.toString();
    router.replace(`/${orgId}/sales${query ? `?${query}` : ""}`, { scroll: false });
  }, [answered, orgId, requested, router, searchParams]);
}
