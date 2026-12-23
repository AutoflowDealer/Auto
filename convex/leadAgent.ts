import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { internalMutation } from "./functions";
import {
  beginLeadShadowJob,
  leadShadowEventValidator,
  leadShadowJobValidator,
  leadShadowOutcomeValidator,
  recordLeadShadowReply,
  runLeadShadowJob,
  type LeadShadowJob,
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
