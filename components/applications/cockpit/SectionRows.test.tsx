import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Amount } from "./SectionRows";

afterEach(cleanup);

test("a loss in an Arabic currency keeps its minus with its digits", () => {
  const { container } = render(<div dir="rtl"><Amount>-1,500 د.أ</Amount></div>);
  expect(container.textContent).toBe("-1,500 د.أ");
  expect(screen.getByText("-1,500").getAttribute("dir")).toBe("ltr");
});
