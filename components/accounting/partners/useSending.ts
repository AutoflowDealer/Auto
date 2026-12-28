import { useState } from "react";
import { ConvexError } from "convex/values";
import { toast } from "@/components/ui/sonner";
import { getLocalizedErrorMessage } from "@/lib/errors";
import type { Said } from "../page/said";

/** `lost`: no answer came, so nobody here knows whether the server recorded it. */
export type Outcome = "done" | "refused" | "lost";

/**
 * Sends a command and says how it went. Only the server's own refusal is proof that nothing was recorded. Any other
 * failure may have come after the record, and is `lost`.
 */
export function useSending(t: Said["t"]) {
  const [refusal, setRefusal] = useState<string | null>(null);
  async function send(command: () => Promise<unknown>, done: string): Promise<Outcome> {
    setRefusal(null);
    try {
      await command();
    } catch (error) {
      if (!(error instanceof ConvexError)) return "lost";
      setRefusal(getLocalizedErrorMessage(error, t));
      return "refused";
    }
    toast.success(t(done));
    return "done";
  }
  return {
    refusal,
    send,
    /** Nothing was sent, and this is why. */
    hold(reason: string | null): false {
      setRefusal(reason === null ? null : t(reason));
      return false;
    },
  };
}
