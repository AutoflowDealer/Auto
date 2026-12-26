import { expect, it, vi } from "vitest";
import { localCarCrop } from "./vehiclePhoto";

const detector = vi.hoisted(() => ({ detect: vi.fn(), close: vi.fn() }));
vi.mock("@mediapipe/tasks-vision", () => ({
  FilesetResolver: { forVisionTasks: vi.fn(async () => ({})) },
  ObjectDetector: { createFromOptions: vi.fn(async () => detector) },
}));

it("refuses images without a prominent car and releases the detector", async () => {
  const frame = document.createElement("canvas");
  frame.width = 800;
  frame.height = 1000;
  detector.detect
    .mockReturnValueOnce({ detections: [] })
    .mockReturnValueOnce({
      detections: [{ boundingBox: { width: 80, height: 80 } }],
    });
  await expect(localCarCrop(frame)).rejects.toThrow("Car not clear");
  await expect(localCarCrop(frame)).rejects.toThrow("Car not clear");
  expect(detector.close).toHaveBeenCalledTimes(2);
});
