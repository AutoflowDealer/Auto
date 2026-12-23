import * as z from "zod";

const customer = z.union([
  z.string().min(1),
  z.object({ firstName: z.string().min(1), lastName: z.string().min(1), phone: z.string().optional() }),
]);

/** A new lead needs somebody, on file or named here, and how they reached us. The server checks the rest. */
export const newLeadSchema = z.object({ customer, source: z.string().min(1) });
