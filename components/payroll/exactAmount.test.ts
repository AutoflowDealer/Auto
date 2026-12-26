import { expect, test } from "vitest";
import { exactAmount } from "./exactAmount";

test.each([
  ["JOD", "25.123", true],
  ["JOD", "25.1234", false],
  ["JOD", "8999999999999.029", false], // display would change
  ["JOD", "8999999999999.03", false], // server would store one fils less
  ["USD", "0.29", true],
  ["USD", "0.291", false],
  ["JPY", "12", true],
  ["JPY", "12.1", false],
  ["JOD", "", false],
  ["JOD", "-3", false],
  ["JOD", "0", false],
  ["JOD", "1e3", false],
] as const)(
  "confirming %s %s preserves the typed value: %s",
  (code, amount, expected) => {
    expect(exactAmount(amount, code)).toBe(expected);
  },
);
