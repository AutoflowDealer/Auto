"use client";

import { Component, type ReactNode } from "react";
import * as Sentry from "@sentry/nextjs";

/**
 * Convex's `useQuery` rethrows a failed query during render. A money surface
 * mounted inside a larger screen (the deal cockpit, the Collections tab) must
 * degrade to its own localized fallback instead of taking that screen down.
 * The raw error is logged and reported, never shown. Key the boundary by whatever identifies
 * the surface's data (org, sale) so moving to other data clears a failure.
 */
export class MoneySurfaceErrorBoundary extends Component<
  { children: ReactNode; fallback: ReactNode; onError?: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error(error);
    // A contained failure never reaches the dashboard's error page, which reports to Sentry (SCRUM-1199).
    Sentry.captureException(error);
    this.props.onError?.();
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
