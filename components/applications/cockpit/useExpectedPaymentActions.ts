import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "@/components/ui/sonner";
import { getErrorMessage } from "@/lib/errors";
import type { DealCockpitViewProps } from "./DealCockpitViewProps";
import {
  expectedPaymentReflected,
  type useRecordedFeedback,
} from "./recordedFeedback";

export function useExpectedPaymentActions({
  orgId,
  applicationId,
  chequeAllowed,
  trackRecorded,
  t,
}: Readonly<{
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  /** False on a cash deal, where the form must not offer the finance-company cheque the server refuses. */
  chequeAllowed: boolean;
  trackRecorded: ReturnType<typeof useRecordedFeedback>["track"];
  t: (key: string) => string;
}>) {
  const registerExpectedPayment = useMutation(
    api.applications.registerExpectedPayment,
  );
  const correctExpectedPayment = useMutation(
    api.applications.correctExpectedPayment,
  );
  const attestChequeFace = useMutation(api.applications.attestChequeFace);
  const [registeringPayment, setRegisteringPayment] = useState(false);
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const payment: NonNullable<DealCockpitViewProps["expectedPayment"]> = {
    registering: registeringPayment,
    submitting: paymentSubmitting,
    error: paymentError,
    allowCheque: chequeAllowed,
    onOpenChange: (open) => {
      // Every way in (rail or cheque panel) opens a fresh form, never one
      // still carrying a previous attempt's refusal.
      if (open) setPaymentError(null);
      setRegisteringPayment(open);
    },
    onSubmit: async (values) => {
      setPaymentSubmitting(true);
      setPaymentError(null);
      try {
        await trackRecorded(
          () => registerExpectedPayment({ orgId, applicationId, ...values }),
          "ExpectedPaymentRegisteredSuccess",
          { reflectedWhen: expectedPaymentReflected },
        );
        setRegisteringPayment(false);
      } catch (error) {
        const message = getErrorMessage(error);
        setPaymentError(message);
        toast.error(message);
      } finally {
        setPaymentSubmitting(false);
      }
    },
  };
  const cheque: NonNullable<DealCockpitViewProps["fcCheque"]> = {
    onAttest: async (chequeId, faceAmount, note, reviewed) => {
      await attestChequeFace({ orgId, chequeId: chequeId as Id<"postDatedCheques">, faceAmount, note, ...reviewed });
      toast.success(t("FcAttestDone"));
    },
    onCorrect: async (reason, reviewed) => {
      await correctExpectedPayment({ orgId, applicationId, reason, ...reviewed });
      toast.success(t("FcCorrectExpectedPaymentDone"));
    },
  };

  return { payment, cheque };
}
