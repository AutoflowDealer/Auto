export const shadowVehicleFacts = {
  vin: "KNACB81CGN5000001",
  status: "AVAILABLE",
  mileage: 45200,
  color: "White",
  transmission: "Automatic",
  inspectionPassed: true,
};

export function shadowReply(overrides: Record<string, unknown> = {}) {
  return {
    _id: "r1",
    _creationTime: Date.UTC(2026, 11, 20, 9, 30),
    platform: "instagram",
    customerName: "Rana Example",
    customerKey: "customer-1",
    vehicleLabel: "2022 Kia Niro",
    vehicleFacts: shadowVehicleFacts,
    status: "recorded",
    locale: "en",
    intents: ["availability"],
    replyText: "The 2022 Kia Niro is still with us.",
    ...overrides,
  };
}

export const failedShadowReply = (overrides: Record<string, unknown> = {}) => ({
  _id: "f1",
  _creationTime: Date.UTC(2026, 11, 20, 9, 0),
  platform: "facebook",
  customerName: "Sami Example",
  customerKey: "customer-2",
  status: "failed",
  failureReason: "timeout",
  ...overrides,
});
