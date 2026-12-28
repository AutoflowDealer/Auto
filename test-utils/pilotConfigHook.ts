import { beforeAll } from "vitest";
import { assertPilotCertifyingConfig } from "./pilotConfigParity";
import type { PilotSwitchKey } from "../lib/pilotCapabilityManifest";

/** Register the same source-backed parity check for every pilot-certifying UI suite. */
export function beforePilotCertifyingConfig(only?: readonly PilotSwitchKey[]): void {
  // The cold census parses and type-binds every non-test source file, once per test file. Coverage
  // slows that work: measured 2026-12-28 over 2,651 files, parse 1.7 s -> 9.8 s, bind 0.7 s -> 5.2 s,
  // whole census about 6 s -> 21 s. CI also runs two coverage batches at once, and on slower runners
  // this hook passed 30 s with no mismatch. Only the time limit is wide; the check is unchanged.
  beforeAll(() => assertPilotCertifyingConfig(only), 120_000);
}
