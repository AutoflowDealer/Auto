"use client";

import { ReactNode, useEffect, useRef } from "react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useAuth } from "@clerk/nextjs";
import { forgetUnsent } from "@/components/messages/unsentMessages";
const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

/**
 * Here and not in the dashboard, which may be gone from the page before the sign-out is known.
 * The client keeps a write it could not send yet and sends it as whoever is signed in by then, so a
 * sign-out with such a write starts the page afresh.
 */
function ForgetOnSignOut() {
  const { isLoaded, isSignedIn } = useAuth();
  const wasSignedIn = useRef(false);
  useEffect(() => {
    if (!isLoaded) return;
    if (!isSignedIn) {
      forgetUnsent();
      if (wasSignedIn.current && convex.connectionState().inflightMutations > 0) window.location.reload();
    }
    wasSignedIn.current = Boolean(isSignedIn);
  }, [isLoaded, isSignedIn]);
  return null;
}

export default function ConvexClientProvider({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
      <ForgetOnSignOut />
      {children}
    </ConvexProviderWithClerk>
  );
}
