import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useForm } from "react-hook-form";
import { useState } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import type { VehicleFormValues } from "./vehicle.schema";
import { VehicleAssistant, type Selection } from "./VehicleAssistant";

const mocks = vi.hoisted(() => ({
  action: vi.fn(),
  query: vi.fn(),
  readLicense: vi.fn(),
  carPhoto: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useConvex: () => mocks,
  useQuery: () => true,
}));
vi.mock("@/lib/carIntake/localReader", () => mocks);
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ isRtl: true }),
}));

function Harness() {
  const form = useForm<VehicleFormValues>({
    defaultValues: { make: "", model: "", year: 2026 },
  });
  const [selected, change] = useState<Selection[]>([]);
  return (
    <>
      <VehicleAssistant
        orgId={"sample" as Id<"organizations">}
        form={form}
        selected={selected}
        change={change}
      />
      <input aria-label="model" {...form.register("model")} />
      <output>{selected[0]?.name}</output>
      <output>{selected[0]?.value}</output>
    </>
  );
}
function start() {
  render(<Harness />);
  fireEvent.click(screen.getByRole("button", { name: /قراءة رخصة/ }));
}
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("keeps registration local, waits for reviewed identity and never sends registration fields to catalog", async () => {
  const file = new File(["synthetic"], "private.png", { type: "image/png" });
  mocks.readLicense.mockResolvedValue({
    make: "CHANGAN",
    model: "E-star",
    year: 2022,
    fields: [{ code: 47, value: "00-00000" }],
  });
  mocks.query
    .mockResolvedValueOnce([
      { code: 47, name: "Plate number", existing: false, blocked: false },
    ])
    .mockResolvedValueOnce([
      {
        market: "CN",
        trim: "Sample",
        facts: [],
        standard: [12],
        optional: [],
        listed: [],
      },
      {
        market: "US",
        trim: "Sample",
        facts: [],
        standard: [],
        optional: [],
        listed: [],
      },
    ])
    .mockResolvedValueOnce([
      {
        code: 12,
        name: "Sunroof",
        existing: true,
        blocked: false,
        fieldId: "sample",
      },
    ]);
  start();
  fireEvent.change(screen.getByLabelText("قراءة الرخصة محليًا"), {
    target: { files: [file] },
  });
  await screen.findByText("CHANGAN");
  expect(mocks.action).not.toHaveBeenCalled();
  expect(mocks.carPhoto).not.toHaveBeenCalled();
  expect(mocks.query).toHaveBeenCalledTimes(1);
  expect(mocks.query.mock.calls[0][1]).toEqual({ orgId: "sample" });
  fireEvent.click(screen.getByRole("checkbox", { name: /رقم اللوحة/ }));
  fireEvent.change(screen.getByRole("textbox", { name: /رقم اللوحة/ }), {
    target: { value: "00-12345" },
  });
  expect(screen.getByText("00-12345", { selector: "output" })).toBeDefined();
  fireEvent.click(screen.getByRole("checkbox", { name: /رقم اللوحة/ }));
  for (const name of [/الشركة/, /الموديل/, /سنة الصنع/])
    fireEvent.click(screen.getByRole("button", { name }));
  expect(mocks.query).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: /تأكيد وبحث/ }));
  const select = await screen.findByRole("combobox");
  expect(mocks.query.mock.calls[1][1]).toEqual({
    orgId: "sample",
    make: "CHANGAN",
    model: "E-star",
    year: 2022,
    confirmed: true,
  });
  fireEvent.change(select, { target: { value: "0" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /فتحة سقف/ }));
  expect(screen.getByText("Sunroof", { selector: "output" })).toBeDefined();
  mocks.query.mockRejectedValueOnce(new Error("catalog unavailable"));
  fireEvent.click(screen.getByRole("button", { name: /تأكيد وبحث/ }));
  await screen.findByText(/تعذّرت القراءة/);
  expect(screen.getByText("Sunroof", { selector: "output" })).toBeDefined();
  fireEvent.change(select, { target: { value: "1" } });
  expect(screen.queryByText("Sunroof", { selector: "output" })).toBeNull();
  fireEvent.change(screen.getByLabelText("model"), {
    target: { value: "Other" },
  });
  expect(screen.queryByRole("combobox")).toBeNull();
});
it("refuses a detected registration layout before sharing", async () => {
  mocks.carPhoto.mockRejectedValue(new Error("registration"));
  start();
  fireEvent.change(screen.getByLabelText("صورة السيارة بالذكاء الاصطناعي"), {
    target: {
      files: [new File(["fake"], "sample.png", { type: "image/png" })],
    },
  });
  expect(mocks.action).not.toHaveBeenCalled();
  await waitFor(() => expect(mocks.carPhoto).toHaveBeenCalledTimes(1));
  await screen.findByText(/تعذّرت القراءة/);
  expect(mocks.action).not.toHaveBeenCalled();
});
it("shares only the locally previewed crop after confirmation", async () => {
  mocks.carPhoto.mockResolvedValue("/9j/AA==");
  mocks.action.mockResolvedValue({ make: "Kia", fields: [] });
  start();
  fireEvent.change(screen.getByLabelText("صورة السيارة بالذكاء الاصطناعي"), {
    target: {
      files: [new File(["synthetic"], "test.jpg", { type: "image/jpeg" })],
    },
  });
  await screen.findByAltText("الصورة التي ستُرسل");
  expect(mocks.action).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "إرسال صورة السيارة" }));
  await waitFor(() => expect(mocks.action).toHaveBeenCalledTimes(1));
  expect(mocks.action.mock.calls[0][1]).toEqual({
    orgId: "sample",
    jpeg: "/9j/AA==",
    carPhotoConfirmed: true,
  });
});

it("locks previous choices while reading a replacement", async () => {
  const file = new File(["synthetic"], "private.png", { type: "image/png" });
  mocks.readLicense.mockResolvedValueOnce({
    fields: [{ code: 47, value: "00-11111" }],
  });
  mocks.query.mockResolvedValue([
    { code: 47, name: "Plate number", existing: false, blocked: false },
  ]);
  start();
  const input = screen.getByLabelText("قراءة الرخصة محليًا");
  fireEvent.change(input, { target: { files: [file] } });
  const plate = await screen.findByRole("checkbox", { name: /رقم اللوحة/ });
  const reading = Promise.withResolvers<null>();
  mocks.readLicense.mockReturnValueOnce(reading.promise);
  fireEvent.change(input, { target: { files: [file] } });
  await waitFor(() => expect(mocks.readLicense).toHaveBeenCalledTimes(2));
  expect(plate.matches(":disabled")).toBe(true);
  reading.resolve(null);
  await screen.findByText(/تعذّرت القراءة/);
  expect(plate.matches(":disabled")).toBe(false);
});
