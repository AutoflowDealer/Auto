import { v } from "convex/values";

export const choice = v.object({
  code: v.number(),
  value: v.string(),
  fieldId: v.optional(v.id("orgCustomFields")),
});
export const proposal = v.object({
  ...choice.fields,
  name: v.string(),
  existing: v.boolean(),
});
