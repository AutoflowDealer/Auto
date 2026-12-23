"use client";

import { ReactNode, useEffect } from "react";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useAuth } from "@clerk/nextjs";
import { forgetUnsent } from "@/components/messages/unsentMessages";
const convex = new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

/** Here and not in the dashboard, which may be gone from the page before the sign-out is known. */
function ForgetOnSignOut() {
  const { isLoaded, isSignedIn } = useAuth();
  const signedOut = isLoaded && !isSignedIn;
  useEffect(() => {
    if (signedOut) forgetUnsent();
  }, [signedOut]);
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
