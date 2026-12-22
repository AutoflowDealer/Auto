/**
 * SCRUM-1199: a failure the boundary contains never reaches the dashboard's error page,
 * so the boundary reports it, the same way that page does.
 */
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock("@sentry/nextjs", () => ({ captureException: sentry.captureException }));

import { MoneySurfaceErrorBoundary } from "./MoneySurfaceErrorBoundary";

afterEach(() => { cleanup(); sentry.captureException.mockReset(); vi.restoreAllMocks(); });

function Read({ error }: Readonly<{ error?: Error }>) {
  if (error) throw error;
  return <p>rows</p>;
}

test("a child that throws is reported once, with its error only, and the fallback shows", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const error = new Error("Server Error: token expired");
  const view = render(<MoneySurfaceErrorBoundary fallback={<p>fallback</p>}><Read error={error} /></MoneySurfaceErrorBoundary>);
  view.rerender(<MoneySurfaceErrorBoundary fallback={<p>fallback</p>}><Read error={error} /></MoneySurfaceErrorBoundary>);
  expect(screen.getByText("fallback")).toBeTruthy();
  expect(sentry.captureException.mock.calls).toEqual([[error]]);
});

test("a child that does not throw reports nothing", () => {
  render(<MoneySurfaceErrorBoundary fallback={<p>fallback</p>}><Read /></MoneySurfaceErrorBoundary>);
  expect(screen.getByText("rows")).toBeTruthy();
  expect(screen.queryByText("fallback")).toBeNull();
  expect(sentry.captureException).not.toHaveBeenCalled();
});
