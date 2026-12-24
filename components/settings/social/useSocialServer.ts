import { useAction, useMutation } from "convex/react";
import type { Platform } from "@/components/social-inbox/conversation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Leads, ReadyReplies, ReplyLanguage, SmartReplies } from "./socialFacts";

/**
 * Everything this page changes. The server replaces a whole group at a time and forgets what is left
 * out, so each call here takes the whole group: what is stored, with the one change in it.
 */
export function useSocialServer(orgId: Id<"organizations">) {
  const instagramUrl = useMutation(api.socialIntegrations.createConnectUrl);
  const facebookUrl = useMutation(api.facebookIntegrations.createConnectUrl);
  const instagramOff = useMutation(api.socialIntegrations.disconnect);
  const facebookOff = useMutation(api.facebookIntegrations.disconnect);
  const instagramLeads = useMutation(api.socialIntegrations.setInstagramLeadCreationConfig);
  const facebookLeads = useMutation(api.facebookIntegrations.setFacebookLeadCreationConfig);
  const instagramReady = useMutation(api.socialIntegrations.setInstagramAutoReplyConfig);
  const facebookReady = useMutation(api.facebookIntegrations.setFacebookAutoReplyConfig);
  const smartReplies = useMutation(api.smartReply.setSmartReplyConfig);
  const autoPost = useMutation(api.socialIntegrations.setAutoPostEnabled);
  const choosePage = useAction(api.facebookIntegrations.selectFacebookPage);

  return {
    connectUrl: (platform: Platform) => (platform === "instagram" ? instagramUrl({ orgId }) : facebookUrl({ orgId })),
    disconnect: (platform: Platform) => (platform === "instagram" ? instagramOff({ orgId }) : facebookOff({ orgId })),
    choosePage: (pageId: string) => choosePage({ orgId, pageId }),
    posts: (enabled: boolean) => autoPost({ orgId, enabled }),
    // Each call is written out in full: the contract check cannot follow a bound function that is passed on.
    leads: (platform: Platform, wanted: Leads) =>
      platform === "instagram"
        ? instagramLeads({
            orgId,
            leadFromCommentsEnabled: wanted.comments,
            leadFromDmsEnabled: wanted.dms,
            leadFromDmsRequiresMobile: wanted.onlyWithNumber,
          })
        : facebookLeads({
            orgId,
            leadFromCommentsEnabled: wanted.comments,
            leadFromDmsEnabled: wanted.dms,
            leadFromDmsRequiresMobile: wanted.onlyWithNumber,
          }),
    /** `afterNumber` left out goes back to the built-in text, so it is always given as it should be. */
    ready: (platform: Platform, wanted: ReadyReplies) =>
      platform === "instagram"
        ? instagramReady({
            orgId,
            enabledForDms: wanted.dms,
            enabledForComments: wanted.comments,
            messages: [...wanted.messages],
            mobileReceivedMessage: wanted.afterNumber,
          })
        : facebookReady({
            orgId,
            enabledForDms: wanted.dms,
            enabledForComments: wanted.comments,
            messages: [...wanted.messages],
            mobileReceivedMessage: wanted.afterNumber,
          }),
    /** Texts not given stay as they are. A first payment or a company not given is forgotten. */
    smart: (wanted: SmartReplies, texts: Readonly<Partial<Record<ReplyLanguage, string>>> = {}) =>
      smartReplies({
        orgId,
        instagramEnabled: wanted.instagram.dms || wanted.instagram.comments,
        facebookEnabled: wanted.facebook.dms || wanted.facebook.comments,
        instagramEnabledForDms: wanted.instagram.dms,
        instagramEnabledForComments: wanted.instagram.comments,
        facebookEnabledForDms: wanted.facebook.dms,
        facebookEnabledForComments: wanted.facebook.comments,
        financingMode: wanted.mode,
        defaultDownPaymentPercent: wanted.percent,
        defaultFinanceCompanyId: wanted.companyId,
        visibility: wanted.visibility,
        customTemplatesEn: texts.en,
        customTemplatesAr: texts.ar,
      }),
  };
}
export type SocialServer = ReturnType<typeof useSocialServer>;
