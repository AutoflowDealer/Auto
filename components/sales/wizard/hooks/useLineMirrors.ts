import { useLayoutEffect } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { z } from "zod";
import type { step1Schema } from "../schemas";

type Step1Form = UseFormReturn<z.input<typeof step1Schema>, unknown, z.output<typeof step1Schema>>;

/**
 * SCRUM-1255: the form's car and price fields copy the draft's lines, here and
 * nowhere else. A layout effect, so no click lands between a new line and its copy.
 */
export function useLineMirrors(
  { getValues, setValue }: Pick<Step1Form, "getValues" | "setValue">,
  vehicleId: string,
  total: number
): void {
  useLayoutEffect(() => {
    setValue("vehicleId", vehicleId);
    // Left alone when it already says the total: the single-car price is typed into this field.
    if ((Number(getValues("vehiclePrice")) || 0) !== total) setValue("vehiclePrice", total);
  }, [getValues, setValue, vehicleId, total]);
}
