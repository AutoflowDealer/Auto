// Require the car to be a major part of the frame. No remote model or fallback upload.
export async function localCarCrop(
  image: HTMLCanvasElement,
): Promise<HTMLCanvasElement> {
  const { FilesetResolver, ObjectDetector } =
    await import("@mediapipe/tasks-vision");
  const base = location.origin + "/vehicle-reader/";
  const detector = await ObjectDetector.createFromOptions(
    await FilesetResolver.forVisionTasks(base.slice(0, -1)),
    {
      baseOptions: { modelAssetPath: base + "efficientdet_lite0.tflite" },
      categoryAllowlist: ["car", "truck"],
      runningMode: "IMAGE",
      scoreThreshold: 0.55,
      maxResults: 1,
    },
  );
  try {
    const detection = detector.detect(image).detections?.[0];
    const box = detection?.boundingBox;
    if (!box || box.width * box.height < image.width * image.height * 0.22)
      throw new Error("Car not clear");
    const x = Math.max(0, Math.floor(box.originX)),
      y = Math.max(0, Math.floor(box.originY));
    const canvas = document.createElement("canvas");
    canvas.width = Math.min(image.width - x, Math.ceil(box.width));
    canvas.height = Math.min(image.height - y, Math.ceil(box.height));
    const ctx = canvas.getContext("2d");
    if (!ctx || canvas.width < 100 || canvas.height < 75)
      throw new Error("Car not clear");
    ctx.drawImage(image, -x, -y);
    return canvas;
  } finally {
    detector.close();
  }
}
