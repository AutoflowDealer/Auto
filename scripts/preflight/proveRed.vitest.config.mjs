// Used only by proveRed.mjs: the repo's Vitest config plus the one-file text substitution.
import { mergeConfig } from "vitest/config";
import base from "../../vitest.config";
import { overlayPlugin } from "./proveRed.mjs";

export default mergeConfig(base, { plugins: [overlayPlugin(process.env.PROVE_RED_OVERLAY)] });
