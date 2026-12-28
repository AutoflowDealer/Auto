import type { notificationsWithheldAr } from "../domains/notificationsWithheld";

export const notificationsWithheldStandard: Partial<Record<keyof typeof notificationsWithheldAr, string>> = {
  Notif_DepositReleased_MessageNoAmount: "حرّر {actorName} عربوناً.",
  Notif_CollectionChequeReturned_MessageNoAmount: "وضع {actorName} علامة «مرتجع» على شيك.",
};
