import { ConvexError, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireOwnedRow } from "../utils/tenancy";
import { isSystemOwnerRole, PERMISSIONS } from "../utils/permissions";
import { choice, proposal } from "./validators.shared";
import { equipment } from "../../lib/carIntake/fields";

export function assertIntakeRole(
  orgId: Id<"organizations">,
  role: Doc<"roles">,
) {
  if (role.orgId !== orgId || role.isDeleted) {
    throw new ConvexError("Vehicle access is unavailable.");
  }
}

type Choice = Infer<typeof choice>;
type Proposal = Infer<typeof proposal>;

function normalized(s: string) {
  return s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_.()-]+/gu, "")
    .replace(/[\u064B-\u0652]+/gu, "");
}
function customKey(code: number) {
  return equipment[code][0]
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/_$/, "");
}
function invalid(): never {
  throw new ConvexError("Please review the vehicle fields and try again.");
}
const numeric = (code: number) => code >= 43 && code <= 45;

// Never infer that a field is missing from a truncated list.
const MAX_FIELDS = 256;
async function vehicleDefinitions(ctx: QueryCtx, orgId: Id<"organizations">) {
  const fields = await ctx.db
    .query("orgCustomFields")
    .withIndex("by_org_entity", (q) =>
      q.eq("orgId", orgId).eq("entityType", "vehicle"),
    )
    .take(MAX_FIELDS + 1);
  return fields.length > MAX_FIELDS ? null : fields;
}

export async function fieldTargets(ctx: QueryCtx, orgId: Id<"organizations">) {
  return matchFields(await vehicleDefinitions(ctx, orgId));
}

function matchFields(fields: Doc<"orgCustomFields">[] | null) {
  if (!fields)
    return equipment.map(([name], code) => ({
      code,
      name,
      existing: false,
      blocked: true,
    }));
  return equipment.map(([en, ar], code) => {
    const names = new Set([en, ar, customKey(code)].map(normalized));
    const matches = fields.filter(
      (f) =>
        names.has(normalized(f.fieldName)) || names.has(normalized(f.fieldKey)),
    );
    const f = matches[0];
    if (!f)
      return {
        code,
        name: en,
        existing: false,
        blocked: fields.length >= MAX_FIELDS,
      };
    const yes =
      f.fieldType === "select" && code < 43
        ? f.options?.find((o) => ["yes", "نعم"].includes(normalized(o)))
        : undefined;
    const blocked =
      matches.length !== 1 ||
      !f.isActive ||
      !(
        f.fieldType === "text" ||
        (numeric(code) && f.fieldType === "number") ||
        yes
      );
    return {
      code,
      name: f.fieldName,
      existing: true,
      fieldId: f._id,
      blocked,
      ...(yes ? { yes } : {}),
    };
  });
}

function checkValue(code: number, value: string) {
  if (code === -1) return; // User-typed value, independently checked against its stored definition.
  if (code < 43) {
    if (value !== "Yes") invalid();
    return;
  }
  const format = [
    /^(?:[1-9]|[12]\d)$/,
    /^[1-9]\d{1,4}$/,
    /^[1-9]\d{0,3}(?:\.\d{1,4})?$/,
    /^[1-9]\d{0,3}(?:\.\d+)?(?: [A-Z0-9]{2,8})?$/,
    /^\d{1,2}-\d{1,5}$/,
  ];
  if (value.length > 25 || !format[code - 43]?.test(value)) invalid();
}

export async function prepareFields(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  items: Choice[],
): Promise<Proposal[]> {
  return (await validateFields(ctx, orgId, items)).proposals;
}

async function validateFields(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  items: Choice[],
) {
  if (!items.length || items.length > 80) invalid();
  const definitions = await vehicleDefinitions(ctx, orgId);
  if (
    !definitions ||
    definitions.length + items.filter((item) => !item.fieldId).length >
      MAX_FIELDS
  )
    invalid();
  const targets = matchFields(definitions);
  const seen = new Set<string>();
  const proposals: Proposal[] = [];
  for (const item of items) {
    const key = item.fieldId ?? "new" + item.code;
    if (seen.has(key)) invalid();
    seen.add(key);
    proposals.push(await validateField(ctx, orgId, item, targets));
  }
  return { proposals, definitions };
}

function existingFieldProposal(
  code: number,
  value: string,
  def: Doc<"orgCustomFields"> | null,
): Proposal {
  if (!def) invalid();
  if (def.fieldType === "select" && !def.options?.includes(value)) invalid();
  if (def.fieldType === "number" && !Number.isFinite(Number(value))) invalid();
  if (def.fieldType === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid();
  return { code, value, fieldId: def._id, name: def.fieldName, existing: true };
}

async function validateField(
  ctx: QueryCtx,
  orgId: Id<"organizations">,
  { code, fieldId, value }: Choice,
  targets: ReturnType<typeof matchFields>,
): Promise<Proposal> {
  if (
    !Number.isInteger(code) ||
    code < -1 ||
    code >= equipment.length ||
    !value.trim() ||
    value.length > 256
  )
    invalid();
  const def = fieldId
    ? await requireOwnedRow(ctx, orgId, "orgCustomFields", fieldId)
    : null;
  if (def && (!def.isActive || def.entityType !== "vehicle")) invalid();
  if (code === -1) return existingFieldProposal(code, value, def);

  const target = targets[code];
  if (
    !target ||
    target.blocked ||
    ("fieldId" in target ? target.fieldId : undefined) !== fieldId
  )
    invalid();
  checkValue(code, value);
  return {
    code,
    value,
    name: target.name,
    existing: target.existing,
    ...(fieldId ? { fieldId } : {}),
  };
}

export async function applyFields(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  vehicleId: Id<"vehicles">,
  items: Proposal[],
  role: Doc<"roles">,
) {
  if (
    !isSystemOwnerRole(role) &&
    !(
      role.name === "MANAGER" &&
      role.permissions.includes(PERMISSIONS.CREATE_VEHICLES) &&
      role.permissions.includes(PERMISSIONS.EDIT_VEHICLES)
    )
  )
    throw new ConvexError("Manager approval is required.");
  const { proposals: checked, definitions } = await validateFields(
    ctx,
    orgId,
    items,
  );
  let order = definitions.reduce((next, f) => Math.max(next, f.order + 1), 0);
  for (const [index, item] of checked.entries()) {
    if (
      item.name !== items[index].name ||
      item.existing !== items[index].existing
    )
      invalid();
    const fieldId =
      item.fieldId ??
      (await ctx.db.insert("orgCustomFields", {
        orgId,
        entityType: "vehicle",
        fieldKey: customKey(item.code),
        fieldName: item.name,
        fieldType: numeric(item.code) ? "number" : "text",
        isActive: true,
        isRequired: false,
        order: order++,
      }));
    const f = definitions.find((def) => def._id === fieldId);
    const value =
      item.code >= 0 && f?.fieldType === "select"
        ? f.options?.find((o) => ["yes", "نعم"].includes(normalized(o)))
        : item.value;
    if (!value) invalid();
    await ctx.db.insert("orgCustomFieldValues", {
      orgId,
      entityId: vehicleId,
      entityType: "vehicle",
      fieldId,
      value,
    });
  }
}
