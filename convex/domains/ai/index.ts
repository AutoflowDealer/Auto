/**
 * AI provider key store and AI draft switches (SCRUM-980).
 *
 * Interface: `sealProviderKey` (action side, takes the untrusted request as
 * `unknown` and parses it by hand, because Convex prints the whole argument
 * object, key included, when argument validation fails) and
 * `storeSealedProviderKey` (mutation side) save a provider key; `sealedProviderKeyValidator` and the
 * `SealedProviderKey` type describe the value passed between them.
 * `removeProviderKey` deletes a key. `providerKeyStatusValidator` and the
 * `ProviderKeyStatus` type describe the client-safe status of a key: a `set`
 * variant with `last4` and `setAt`, or an `unset` variant. `readAiControlState`, `readOrgAiSettings`,
 * `setMasterSwitch`, `setOrgSwitch` and `isAiDraftEnabledForOrg` cover the
 * platform and per-dealership switches. `scheduleLeadShadow` and the `leadShadow*`
 * functions are the lead agent's shadow mode, which records and never sends;
 * `readLeadShadowReplies` and `rateLeadShadowReply` let a super admin review what it recorded.
 *
 * Invariants: the plaintext key exists only in an action's memory and is never
 * a persisted function argument. No query returns ciphertext or IV. Every key
 * change is audited with the last four characters only. Saving fails closed
 * when the master key is missing or malformed.
 *
 * Error modes (fixed text, never echo the input): AI_KEY_FORMAT_INVALID,
 * AI_KEY_ENCRYPTION_NOT_CONFIGURED, AI_KEY_SAVE_FAILED.
 *
 * Configuration: env `AI_KEY_ENCRYPTION_KEY`, the base64 of 32 random bytes.
 *
 * Read costs: `isAiDraftEnabledForOrg` is three bounded reads: `.first()` on the
 * one-row platform switch table (no index), then the dealership switch and the
 * provider key row, each through an index.
 * `readAiControlState` reads at most 101 enabled dealerships (100 listed, the
 * extra row sets `truncated`).
 */
export {
  sealProviderKey,
  storeSealedProviderKey,
  sealedProviderKeyValidator,
  type SealedProviderKey,
  providerKeyStatusValidator,
  type ProviderKeyStatus,
  removeProviderKey,
  readSealedProviderKey,
} from "./keyStore";
export {
  readAiControlState,
  readOrgAiSettings,
  setMasterSwitch,
  setOrgSwitch,
  setOrgLeadAgentShadow,
  isAiDraftEnabledForOrg,
  isBeingDeleted,
} from "./settings";
export { scheduleLeadShadow } from "./leadAgent/shadowTrigger";
export {
  beginLeadShadowJob,
  recordLeadShadowReply,
  runLeadShadowJob,
  leadShadowEventValidator,
  leadShadowJobValidator,
  leadShadowOutcomeValidator,
  type LeadShadowJob,
} from "./leadAgent/shadowJob";
export {
  readLeadShadowReplies,
  rateLeadShadowReply,
  leadShadowFilterValidator,
  canReadReviewMessages,
  leadShadowReplyViewValidator,
} from "./leadAgent/shadowRating";
export { runGenerateDraft, testProviderConnection, writeDailyAdvice } from "./draftLifecycle";
export {
  DRAFT_EXPIRY_MS,
  completePendingDraft,
  expirePendingDraft,
  readDraftForStaff,
  requestDraftForStaff,
} from "./draftRequest";
export { loadDraftJobData } from "./draftJob";
export { dmSendArgs, linkReplyDraft, requireSendAccess } from "./draftSendLink";
export {
  draftJobValidator,
  draftOutcomeValidator,
  draftViewValidator,
} from "./draftValidators";
export { connectionTestResultValidator } from "./provider";

export {
  EXPENSE_PROPOSAL_EXPIRY_MS,
  completePendingProposal,
  expirePendingProposal,
  readExpenseProposalForStaff,
  proposalCurrency,
  requestExpenseProposalForStaff,
} from "./expenseProposalRequest";
export { loadExpenseJobData, runGenerateExpenseProposal } from "./expenseProposalJob";
export {
  expenseJobValidator,
  expenseOutcomeValidator,
  expenseProposalViewValidator,
} from "./expenseProposalValidators";

export { openSealedKey } from "./draftLifecycle";
export { clauses } from "./dealerBatchInput";
export { batchPlan, BATCH_MODEL, presentBatch } from "./dealerBatch";
export { activeEmployee, assistantIntent, cancelsReview, currencyMatches, permitsPaidExtraction, words, type AssistantIntent } from "./assistantScope";
export { capabilities, extract, parseFields, validCorrection, type Field } from "./dealerFields";
export { localFields } from "./dealerLocal";
export { interpretQuestion, QUESTION_MODEL } from "./dealerLanguage";
export { readRecords } from "./dealerReads";
export { prepare } from "./dealerReview";
export { type ExpenseJob } from "./expenseProposalJob";
export { createClient, ANTHROPIC_DRAFT_MODEL, ANTHROPIC_LEAD_READING_MODEL } from "./anthropicAdapter";
export { isTranscriberConfigured } from "./voiceTranscriptHttpAdapter";
export { authorizeVoiceNoteForStaff } from "./voiceTranscriptRequest";
export { runTranscribeVoiceNote } from "./voiceTranscriptRun";
export { voiceNoteResultValidator } from "./voiceTranscriptProvider";
export { beginReview, replayReview, privateRow, present, expired, reviewWindow, receipts, blocked, unavailable, type Start, type Reply, type Proposal } from "./dealerIntake";
export {
  beginPlaygroundTurn,
  listPlaygroundCars,
  playgroundTurnContext,
  playgroundTurnResult,
  runPlaygroundTurn,
} from "./leadAgent/playground";
