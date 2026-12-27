import { ConvexError, v } from "convex/values";
import type { Infer } from "convex/values";
import { internal } from "./_generated/api";
import { action, internalAction, internalQuery, query } from "./_generated/server";
import { internalMutation, mutation } from "./functions";
import { getOrgCurrency } from "./accounting/workflowHooks";
import { PERMISSIONS } from "./utils/permissions";
import { requireTenantAuth } from "./utils/tenancy";
import {
  activeEmployee, currencyMatches, permitsPaidExtraction,
  completePendingProposal,
  EXPENSE_PROPOSAL_EXPIRY_MS,
  expenseJobValidator,
  expenseOutcomeValidator,
  expenseProposalViewValidator,
  expirePendingProposal,
  authorizeVoiceNoteForStaff,
  isAiDraftEnabledForOrg,
  isTranscriberConfigured,
  loadExpenseJobData,
  readExpenseProposalForStaff,
  requestExpenseProposalForStaff,
  runGenerateExpenseProposal,
  runTranscribeVoiceNote,
  voiceNoteResultValidator,
} from "./domains/ai";

/**
 * Doors for the dealership assistant, slice 1: staff describe an expense in a message and get a
 * PROPOSAL (suggested form values). Logic lives in `convex/domains/ai`. No function here records an
 * expense or touches the ledger: the web app opens the normal expense form with the proposal, and
 * the staff member checks and saves it there.
 */

export const getAvailability = query({
  args: { orgId: v.id("organizations") },
  returns: v.object({ enabled: v.boolean(), voice: v.boolean() }),
  handler: async (ctx, args) => {
    const { user, membership, role } = await requireTenantAuth(ctx, args.orgId);
    if(!activeEmployee(membership,role,user)) return {enabled:false,voice:false};
    const enabled = await isAiDraftEnabledForOrg(ctx, args.orgId);
    return { enabled, voice: enabled && isTranscriberConfigured() };
  },
});

export const requestExpenseProposal = mutation({
  args: { orgId: v.id("organizations"), message: v.string() },
  returns: v.object({ proposalId: v.id("aiAssistantProposals") }),
  handler: async (ctx, args) => {
    const { user, membership, role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.CREATE_EXPENSES]);
    if (!activeEmployee(membership,role,user)) throw new ConvexError("This request is unavailable.");
    const { proposalId } = await requestExpenseProposalForStaff(ctx, args, user._id);
    if (!permitsPaidExtraction(args.message) || !currencyMatches(args.message, await getOrgCurrency(ctx, args.orgId))) {
      await ctx.db.patch(proposalId, { status: "not_expense", completedAt: Date.now() });
      return { proposalId };
    }
    await ctx.scheduler.runAfter(0, internal.aiAssistant.generateExpenseProposal, { proposalId });
    await ctx.scheduler.runAfter(EXPENSE_PROPOSAL_EXPIRY_MS, internal.aiAssistant.expireExpenseProposal, { proposalId });
    return { proposalId };
  },
});

export const getExpenseProposal = query({
  args: { orgId: v.id("organizations"), proposalId: v.id("aiAssistantProposals") },
  returns: expenseProposalViewValidator,
  handler: async (ctx, args) => {
    const { user, membership, role } = await requireTenantAuth(ctx, args.orgId, [PERMISSIONS.CREATE_EXPENSES]);
    if (!activeEmployee(membership,role,user)) throw new ConvexError("This request is unavailable.");
    return await readExpenseProposalForStaff(ctx, args, user._id);
  },
});

export const loadExpenseJob = internalQuery({
  args: { proposalId: v.id("aiAssistantProposals") },
  returns: expenseJobValidator,
  handler: async (ctx, args) => await loadExpenseJobData(ctx, args.proposalId),
});

export const completeExpenseProposal = internalMutation({
  args: { proposalId: v.id("aiAssistantProposals"), outcome: expenseOutcomeValidator },
  returns: v.null(),
  handler: async (ctx, args) => {
    await completePendingProposal(ctx, args.proposalId, args.outcome);
    return null;
  },
});

export const expireExpenseProposal = internalMutation({
  args: { proposalId: v.id("aiAssistantProposals") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await expirePendingProposal(ctx, args.proposalId);
    return null;
  },
});

/**
 * The provider call. The plaintext key exists only inside `runExpenseProposalJob`: this door
 * passes the sealed key through and never opens it.
 */
export const generateExpenseProposal = internalAction({
  args: { proposalId: v.id("aiAssistantProposals") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { proposalId } = args;
    await runGenerateExpenseProposal({
      load: () => ctx.runQuery(internal.aiAssistant.loadExpenseJob, { proposalId }),
      complete: (outcome) => ctx.runMutation(internal.aiAssistant.completeExpenseProposal, { proposalId, outcome }),
    });
    return null;
  },
});

/** Permission, gate and rate limits for one voice note. Runs before the audio is read; writes only counters. */
export const authorizeVoiceNote = internalMutation({
  args: { orgId: v.id("organizations") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { user, membership, role } = await requireTenantAuth(ctx, args.orgId);
    if (!activeEmployee(membership,role,user)) throw new ConvexError("This request is unavailable.");
    return await authorizeVoiceNoteForStaff(ctx, args, user._id);
  },
});

/**
 * Voice becomes text and nothing else: the audio is this call's argument, goes to the transcriber and
 * is dropped when the call returns. No table, no file storage, no scheduler. The screen shows the text
 * for the member to edit before the existing requestExpenseProposal is used. An ACTION, because it
 * makes an outbound call; the member's identity reaches `authorizeVoiceNote` through ctx.runMutation.
 */
export const transcribeVoiceNote = action({
  args: { orgId: v.id("organizations"), audio: v.bytes(), mimeType: v.string() },
  returns: voiceNoteResultValidator,
  handler: async (ctx, args): Promise<Infer<typeof voiceNoteResultValidator>> => {
    return await runTranscribeVoiceNote({
      authorize: () => ctx.runMutation(internal.aiAssistant.authorizeVoiceNote, { orgId: args.orgId }),
      audio: args.audio,
      mimeType: args.mimeType,
    });
  },
});
