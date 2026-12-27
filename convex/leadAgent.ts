import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction, query } from "./_generated/server";
import { internalMutation } from "./functions";
import {
  beginLeadShadowJob,
  leadShadowEventValidator,
  leadShadowJobValidator,
  leadShadowOutcomeValidator,
  recordLeadShadowReply,
  runLeadShadowJob,
  type LeadShadowJob,
  beginPlaygroundTurn,
  listPlaygroundCars,
  playgroundTurnContext,
  playgroundTurnResult,
  runPlaygroundTurn,
} from "./domains/ai";

/** Internal doors for the lead agent's shadow job. Logic lives in `convex/domains/ai/leadAgent`. */

export const beginShadowReply = internalMutation({
  args: { event: leadShadowEventValidator },
  returns: leadShadowJobValidator,
  handler: async (ctx, args) => await beginLeadShadowJob(ctx, args.event),
});

export const recordShadowReply = internalMutation({
  args: { event: leadShadowEventValidator, outcome: leadShadowOutcomeValidator },
  returns: v.null(),
  handler: async (ctx, args) => {
    await recordLeadShadowReply(ctx, args.event, args.outcome);
    return null;
  },
});

export const runShadowReply = internalAction({
  args: { event: leadShadowEventValidator, text: v.string() },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    await runLeadShadowJob({
      text: args.text,
      begin: (): Promise<LeadShadowJob> => ctx.runMutation(internal.leadAgent.beginShadowReply, { event: args.event }),
      record: (outcome) => ctx.runMutation(internal.leadAgent.recordShadowReply, { event: args.event, outcome }),
    });
    return null;
  },
});

export const playgroundCars = query({
  args: { orgId: v.id("organizations") },
  returns: v.array(v.object({ id: v.id("vehicles"), label: v.string() })),
  handler: async (ctx, { orgId }) => await listPlaygroundCars(ctx, orgId),
});

export const beginPlayground = internalMutation({
  args: { orgId: v.id("organizations"), vehicleId: v.optional(v.id("vehicles")) },
  returns: playgroundTurnContext,
  handler: async (ctx, args) => await beginPlaygroundTurn(ctx, args),
});

export const playCustomerMessage = action({
  args: {
    orgId: v.id("organizations"),
    vehicleId: v.optional(v.id("vehicles")),
    text: v.string(),
    isFirstReply: v.boolean(),
  },
  returns: playgroundTurnResult,
  handler: async (ctx, { text, isFirstReply, ...scope }): Promise<Infer<typeof playgroundTurnResult>> => {
    return await runPlaygroundTurn({
      text,
      isFirstReply,
      begin: (): Promise<Infer<typeof playgroundTurnContext>> => ctx.runMutation(internal.leadAgent.beginPlayground, scope),
    });
  },
});
