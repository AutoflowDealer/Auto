import { vi } from "vitest";

// A tracing fake with the state machine of the real Playwright server
// (playwright-core coreBundle Tracing.start/startChunk/stop), unlike an
// always-succeeding vi.fn() pair. SCRUM-826 / SCRUM-824 G4: the
// Playwright TEST RUNNER starts tracing itself on every context created while
// a test runs (trace: "retain-on-failure"), so a handler's own tracing.start()
// threw "Tracing has been already started" and both attack workers died with
// HARNESS_ERROR. Mock-only tracing could never see that.
export function makeStatefulTracing() {
  const machine = { started: false, recording: false };
  const writtenPaths: string[] = [];
  const startOptions: unknown[] = [];
  return {
    machine,
    writtenPaths,
    startOptions,
    start: vi.fn(async (options?: unknown) => {
      if (machine.started) {
        throw new Error("tracing.start: Tracing has been already started");
      }
      startOptions.push(options);
      machine.started = true;
      machine.recording = true;
    }),
    startChunk: vi.fn(async () => {
      // Server behavior: a running chunk is discarded, then a new one begins.
      if (!machine.started) {
        throw new Error(
          "tracing.startChunk: Must start tracing before starting a new chunk",
        );
      }
      machine.recording = true;
    }),
    stop: vi.fn(async (options?: { path?: string }) => {
      if (!machine.started) {
        throw new Error("tracing.stop: Must start tracing before stopping");
      }
      if (options?.path && machine.recording) writtenPaths.push(options.path);
      machine.started = false;
      machine.recording = false;
    }),
  };
}
