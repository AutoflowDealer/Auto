"use client";

import { Component, type ReactNode } from "react";
import * as Sentry from "@sentry/nextjs";
import { usePathname } from "next/navigation";

/** The one way a failed widget is reported, also for a failure its caller handles without showing it. */
export function reportWidgetError(widget: string, error: unknown) {
  console.error(`[optional-widget:${widget}]`, error);
  try {
    Sentry.captureException(error, { tags: { widget } });
  } catch {
    // Reporting must never throw out of the boundary.
  }
}

interface FenceProps {
  widget: string;
  resetKey: string | null;
  fallback: ReactNode;
  children: ReactNode;
}

/**
 * Convex's `useQuery` throws during render when a query fails (for example a
 * screen deployed minutes before its backend function). A widget whose absence
 * stops no page's primary task must not take the whole shell down: it renders
 * `fallback` (nothing by default), the error is reported, and the widget is
 * tried again when `resetKey` changes. Never use this for required content.
 */
class Fence extends Component<FenceProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    reportWidgetError(this.props.widget, error);
  }

  componentDidUpdate(previous: FenceProps) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

interface OptionalWidgetBoundaryProps {
  /** Short stable name used in the error report. */
  widget: string;
  /** Overrides the route as the key that gives a failed widget another chance. */
  resetKey?: string | null;
  fallback?: ReactNode;
  children: ReactNode;
}

export function OptionalWidgetBoundary({ widget, resetKey, fallback = null, children }: OptionalWidgetBoundaryProps) {
  const pathname = usePathname();
  return (
    <Fence widget={widget} resetKey={resetKey === undefined ? pathname : resetKey} fallback={fallback}>
      {children}
    </Fence>
  );
}
