/** SCRUM-939: navigation must never become the vehicle's final confirmation. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { toast } from "@/components/ui/sonner";

const catalogDelay = vi.hoisted(() => vi.fn<() => Promise<void>>());
const mutations = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>());
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => ({ locked: false }),
    useConvex: () => ({
      query: async (ref: Parameters<typeof getFunctionName>[0]) => {
        if (getFunctionName(ref) === "vehicleAssist:catalog") {
          await catalogDelay();
          return [{market:"CN",trim:"Test",standard:[12],optional:[],facts:[],listed:[]}];
        }
        return [{code:12,name:"Sunroof",existing:false,blocked:false},{code:47,name:"Plate number",existing:false,blocked:false}];
      },
    }),
    useMutation: (reference: Parameters<typeof getFunctionName>[0]) => {
      const name = getFunctionName(reference);
      if (!mutations.has(name)) mutations.set(name, vi.fn(async () => undefined));
      return mutations.get(name)!;
    },
  };
});
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/custom-fields/CustomFieldsSection", () => ({
  CustomFieldsSection: ({ onChange, onActiveFieldIdsChange }: {
    onChange: (values: Record<string, string>) => void;
    onActiveFieldIdsChange: (ids: Id<"orgCustomFields">[]) => void;
  }) => (
    <button type="button" onClick={() => {
      onChange({ "field-1": "Yes", "retired-field": "Some value" });
      onActiveFieldIdsChange(["field-1" as Id<"orgCustomFields">]);
    }}>
      Fill custom fields
    </button>
  ),
  useSaveCustomFieldValues: () => async () => undefined,
}));

vi.mock("@/lib/carIntake/localReader", () => ({
  readLicense: async (file:File) => {
    if (file.name==="unreadable.png") throw new Error("Unreadable");
    return {make:"Changan",model:"E-star",year:2022,fields:[{code:47,value:"00-10000"}]};
  }
}));
import { VehicleDialog } from "./VehicleDialog";

vi.stubGlobal("ResizeObserver", class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

beforeEach(() => {
  mutations.clear();
  vi.spyOn(crypto, "randomUUID").mockReturnValue("00000000-0000-4000-8000-000000000001");
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function fillCreate() {
  fireEvent.change(screen.getByLabelText("Make"), { target: { value: "Toyota" } });
  fireEvent.change(screen.getByLabelText("Model"), { target: { value: "Synthetic" } });
  fireEvent.change(screen.getByLabelText("Color"), { target: { value: "Black" } });
  fireEvent.click(screen.getByRole("button", { name: "VehicleOwnershipOwned" }));
}

async function continueTo(step: string) {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "WizardContinue" })); });
  expect(screen.getByText(step, { selector: "p" })).toBeTruthy();
}

describe("SCRUM-939 vehicle wizard confirmation", () => {
  test("Photos Continue and Availability submit are different DOM nodes", async () => {
    render(<VehicleDialog open onOpenChange={() => undefined} canCreate />);
    fillCreate();
    await continueTo("VehicleWizardDetails");
    await continueTo("VehicleWizardAcquisitionCost");
    await continueTo("Photos");
    const navigation = screen.getByRole("button", { name: "WizardContinue" });
    await continueTo("VehicleWizardAvailability");
    const confirmation = screen.getByRole("button", { name: "AddVehicle" });
    expect(confirmation).not.toBe(navigation);
    expect(navigation.isConnected).toBe(false);
    expect(confirmation.getAttribute("type")).toBe("submit");
    expect(mutations.get("vehicles:create")).not.toHaveBeenCalled();
  });

  test.each([true, false])("early form submit cannot save (canCreate: %s), final confirmation can", async (canCreate) => {
    const close = vi.fn();
    render(<VehicleDialog open onOpenChange={close} canCreate={canCreate} />);
    fillCreate();
    const form = screen.getByRole("dialog").querySelector("form");
    if (!form) throw new Error("Vehicle form missing");
    // Fully valid values ensure schema validation cannot hide an absent step guard.
    await act(async () => { fireEvent.submit(form); });
    expect(mutations.get("vehicles:create")).not.toHaveBeenCalled();
    expect(mutations.get("vehicleEdits:requestCreate")).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    await continueTo("VehicleWizardDetails");
    await continueTo("VehicleWizardAcquisitionCost");
    await continueTo("Photos");
    await continueTo("VehicleWizardAvailability");
    fireEvent.click(screen.getByRole("button", { name: canCreate ? "AddVehicle" : "SubmitForApproval" }));
    await waitFor(() => expect(mutations.get(canCreate ? "vehicles:create" : "vehicleEdits:requestCreate")).toHaveBeenCalledTimes(1));
    expect(close).toHaveBeenCalledWith(false);
    if (canCreate) {
      expect(toast.success).toHaveBeenLastCalledWith("VehicleAdded", { style: { pointerEvents: "none" } });
    } else {
      expect(toast.success).toHaveBeenLastCalledWith("CreationRequestSubmitted");
    }
  });

  test("a late catalog response cannot restore a removed plate in the submitted request", async () => {
    const delayed = Promise.withResolvers<void>();
    catalogDelay.mockReturnValueOnce(delayed.promise);
    render(<VehicleDialog open onOpenChange={() => undefined} canCreate={false} />);
    fillCreate();
    fireEvent.click(screen.getByRole("button", { name: /Read a licence/ }));
    fireEvent.change(screen.getByLabelText("Read e-licence locally"), {
      target: { files: [new File(["fixture"], "vehicle.png", {type:"image/png"})] },
    });
    fireEvent.click(await screen.findByRole("checkbox", { name: /Plate number/ }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm and search/ }));
    expect(catalogDelay).toHaveBeenCalled();
    for (const step of ["VehicleWizardDetails","VehicleWizardAcquisitionCost","Photos","VehicleWizardAvailability"]) await continueTo(step);
    fireEvent.click(screen.getByRole("button", { name:"Remove suggested fields" }));
    await act(async () => { delayed.resolve(); await delayed.promise; });
    fireEvent.click(screen.getByRole("button", { name:"SubmitForApproval" }));
    const send = mutations.get("vehicleEdits:requestCreate");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send?.mock.calls[0][0].intake).toBeUndefined();
  });

  test("keeps a corrected plate through identity acceptance and a failed replacement",async()=>{
    render(<VehicleDialog open onOpenChange={() => undefined} canCreate />);
    fillCreate();
    fireEvent.click(screen.getByRole("button",{name:/Read a licence/}));
    const read=(name:string)=>fireEvent.change(screen.getByLabelText("Read e-licence locally"),{
      target:{files:[new File(["fixture"], name,{type:"image/png"})]},
    });
    read("vehicle.png");
    fireEvent.click(await screen.findByRole("checkbox",{name:/Plate number/}));
    fireEvent.change(screen.getByRole("textbox",{name:"Plate number"}),{target:{value:"00-12345"}});
    fireEvent.click(screen.getByRole("button",{name:/Changan/}));
    expect(screen.getByDisplayValue("00-12345")).toBeDefined();
    read("unreadable.png");
    await screen.findByText(/Could not read this/);
    for(const step of ["VehicleWizardDetails","VehicleWizardAcquisitionCost","Photos","VehicleWizardAvailability"]) await continueTo(step);
    fireEvent.click(screen.getByRole("button",{name:"SubmitForApproval"}));
    await waitFor(()=>expect(mutations.get("vehicleEdits:requestCreate")).toHaveBeenCalledTimes(1));
    expect(mutations.get("vehicleEdits:requestCreate")?.mock.calls[0][0].intake).toMatchObject([{code:47,value:"00-12345"}]);
  });

  test("VIN corrections keep selected equipment on the approval path",async()=>{
    render(<VehicleDialog open onOpenChange={() => undefined} canCreate />);
    fillCreate();
    fireEvent.click(screen.getByRole("button",{name:/Read a licence/}));
    fireEvent.click(screen.getByRole("button",{name:/Confirm and search/}));
    const selector=await screen.findByLabelText(/Choose the matching market/);
    fireEvent.change(selector,{target:{value:"0"}});
    fireEvent.click(screen.getByRole("checkbox",{name:/Sunroof/}));
    fireEvent.change(screen.getByPlaceholderText("17-character VIN"),{target:{value:"VALAD123"}});
    await continueTo("VehicleWizardDetails");
    await continueTo("VehicleWizardAcquisitionCost");
    await continueTo("Photos");
    await continueTo("VehicleWizardAvailability");
    const submit = screen.getByRole("button",{name:"SubmitForApproval"});
    const send = mutations.get("vehicleEdits:requestCreate")!;
    send.mockRejectedValueOnce(new Error("Response lost"));
    await act(async () => { fireEvent.click(submit); });
    await waitFor(()=>expect(send).toHaveBeenCalledTimes(1));
    fireEvent.click(submit);
    await waitFor(()=>expect(send).toHaveBeenCalledTimes(2));
    expect(send.mock.calls[0][0].idempotencyKey).toEqual(expect.any(String));
    expect(send.mock.calls[1][0].idempotencyKey).toBe(send.mock.calls[0][0].idempotencyKey);
    expect(mutations.get("vehicleEdits:requestCreate")?.mock.calls[0][0].intake).toMatchObject([{code:12,value:"Yes"}]);
    expect(mutations.get("vehicles:create")).not.toHaveBeenCalled();
  });

  test("an unacknowledged approval request keeps its key after reopening", async () => {
    vi.mocked(crypto.randomUUID).mockReturnValueOnce("00000000-0000-4000-8000-000000000002");
    const close = vi.fn();
    const { rerender } = render(<VehicleDialog open onOpenChange={close} />);
    const submit = mutations.get("vehicleEdits:requestCreate")!;
    submit.mockRejectedValueOnce(new Error("Response lost"));

    async function sendRequest() {
      fillCreate();
      await continueTo("VehicleWizardDetails");
      await continueTo("VehicleWizardAcquisitionCost");
      await continueTo("Photos");
      await continueTo("VehicleWizardAvailability");
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "SubmitForApproval" })); });
    }

    await sendRequest();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    rerender(<VehicleDialog open={false} onOpenChange={close} />);
    rerender(<VehicleDialog open onOpenChange={close} />);
    await sendRequest();

    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[1][0].idempotencyKey).toBe(submit.mock.calls[0][0].idempotencyKey);
    expect(close).toHaveBeenCalledWith(false);
    rerender(<VehicleDialog open={false} onOpenChange={close} />);
    rerender(<VehicleDialog open onOpenChange={close} />);
    await sendRequest();
    expect(submit).toHaveBeenCalledTimes(3);
    expect(submit.mock.calls[2][0].idempotencyKey).not.toBe(submit.mock.calls[0][0].idempotencyKey);
  });

  test("uses only active dealership field IDs in the approval request", async () => {
    render(<VehicleDialog open onOpenChange={() => undefined} />);
    fillCreate();
    await continueTo("VehicleWizardDetails");
    await continueTo("VehicleWizardAcquisitionCost");
    await continueTo("Photos");
    await continueTo("VehicleWizardAvailability");
    fireEvent.click(screen.getByRole("button", { name: "Fill custom fields" }));
    fireEvent.click(screen.getByRole("button", { name: "SubmitForApproval" }));
    const send = mutations.get("vehicleEdits:requestCreate");
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send?.mock.calls[0][0].intake).toEqual([{ code: -1, value: "Yes", fieldId: "field-1" }]);
  });

  test("edit mode still saves through its submit button", async () => {
    const vehicle: Doc<"vehicles"> = {
      _id: "vehicle_1" as Id<"vehicles">, _creationTime: 1, orgId: "org_1" as Id<"organizations">,
      make: "Toyota", model: "Synthetic", year: 2024, mileage: 100,
      color: "Black", fuelType: "Gasoline", transmission: "Automatic",
      sourceType: "STOCK", status: "AVAILABLE", purchasePrice: 0, sellingPrice: 100,
    };
    render(<VehicleDialog open onOpenChange={() => undefined} vehicle={vehicle} canEdit />);
    const submit = screen.getByRole("button", { name: "SaveChanges" });
    expect(submit.getAttribute("type")).toBe("submit");
    fireEvent.click(submit);
    await waitFor(() => expect(mutations.get("vehicles:update")).toHaveBeenCalledTimes(1));
  });
});

/** SCRUM-711: a failed photo upload must not put a missing storage id into the save. */
describe("vehicle photo upload", () => {
  const vehicle: Doc<"vehicles"> = {
    _id: "vehicle_1" as Id<"vehicles">, _creationTime: 1, orgId: "org_1" as Id<"organizations">,
    make: "Toyota", model: "Synthetic", year: 2024, mileage: 100,
    color: "Black", fuelType: "Gasoline", transmission: "Automatic",
    sourceType: "STOCK", status: "AVAILABLE", purchasePrice: 0, sellingPrice: 100,
  };

  /** Uploads one photo against the given server answer, then saves and returns the ids sent. */
  async function uploadThenSave(answer: Response) {
    const upload = vi.fn(async () => answer);
    vi.stubGlobal("fetch", upload);
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:synthetic" }));
    render(<VehicleDialog open onOpenChange={() => undefined} vehicle={vehicle} canEdit />);
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("Photo input missing");
    await act(async () => {
      fireEvent.change(input, { target: { files: [new File(["x"], "car.png", { type: "image/png" })] } });
    });
    await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "SaveChanges" })); });
    await waitFor(() => expect(mutations.get("vehicles:update")).toHaveBeenCalledTimes(1));
    return mutations.get("vehicles:update")?.mock.calls[0][0].imageIds;
  }

  test.each([
    ["the upload is refused", new Response(JSON.stringify({ code: "BadRequest" }), { status: 400 })],
    ["a refusal carries an id anyway", new Response(JSON.stringify({ storageId: "stale" }), { status: 500 })],
    ["the answer has no storage id", new Response(JSON.stringify({}), { status: 200 })],
    ["the storage id is empty", new Response(JSON.stringify({ storageId: "" }), { status: 200 })],
    ["the storage id is blank", new Response(JSON.stringify({ storageId: "   " }), { status: 200 })],
  ])("nothing is added when %s", async (_name, answer) => {
    expect(await uploadThenSave(answer)).toStrictEqual([]);
    expect(toast.error).toHaveBeenCalledWith("FailedToUploadImage");
  });

  test("a successful upload is saved with the vehicle", async () => {
    expect(await uploadThenSave(new Response(JSON.stringify({ storageId: "storage_1" }), { status: 200 }))).toEqual(["storage_1"]);
  });
});
