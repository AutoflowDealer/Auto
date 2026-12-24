import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const { html2canvas, save, addImage, addPage, captureException } = vi.hoisted(() => ({
  html2canvas: vi.fn(),
  save: vi.fn(),
  addImage: vi.fn(),
  addPage: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("html2canvas", () => ({ default: html2canvas }));
vi.mock("jspdf", () => ({
  jsPDF: class {
    internal = { pageSize: { getWidth: () => 210 } };
    addImage = addImage;
    addPage = addPage;
    save = save;
  },
}));
vi.mock("@sentry/nextjs", () => ({ captureException }));

import { downloadElementAsPdf } from "./htmlToPdf";

const ID = "pdf-test-element";
const FILENAME = "Doc_1.pdf";

function mountHiddenElement(): HTMLElement {
  const element = document.createElement("div");
  element.id = ID;
  element.className = "hidden print:block";
  document.body.appendChild(element);
  return element;
}

function expectRestored(element: HTMLElement): void {
  expect(element.classList.contains("hidden")).toBe(true);
  expect(element.style.display).toBe("");
  expect(element.style.position).toBe("");
  expect(element.style.left).toBe("");
  expect(element.style.top).toBe("");
}

describe("downloadElementAsPdf (SCRUM-1030)", () => {
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    document.body.innerHTML = "";
  });

  afterEach(() => consoleError.mockRestore());

  test("capture failure: returns false, logs and reports the real error, restores the element", async () => {
    const element = mountHiddenElement();
    const failure = new Error('Attempting to parse an unsupported color function "oklch"');
    html2canvas.mockRejectedValue(failure);

    await expect(downloadElementAsPdf(ID, FILENAME)).resolves.toBe(false);
    expect(document.head.querySelector("style")).toBeNull();

    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining(ID), failure);
    expect(captureException).toHaveBeenCalledWith(failure, expect.objectContaining({ tags: expect.objectContaining({ elementId: ID }) }));
    expect(save).not.toHaveBeenCalled();
    expectRestored(element);
  });

  test("missing element: returns false and logs it without capturing", async () => {
    await expect(downloadElementAsPdf("does-not-exist", FILENAME)).resolves.toBe(false);

    expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("does-not-exist"));
    expect(html2canvas).not.toHaveBeenCalled();
  });

  test("success: saves the PDF under the filename, reports nothing, restores the element", async () => {
    const element = mountHiddenElement();
    let baselineRule: string | null | undefined;
    html2canvas.mockImplementation(async () => {
      baselineRule = document.head.querySelector("style")?.textContent;
      return { width: 210, height: 280, toDataURL: () => "data:image/png;base64,AAAA" };
    });

    await expect(downloadElementAsPdf(ID, FILENAME)).resolves.toBe(true);

    // Only while it is drawn: without it every line is drawn too low.
    expect(baselineRule).toContain("display: inline");
    expect(document.head.querySelector("style")).toBeNull();
    expect(addImage).toHaveBeenCalledTimes(1);
    // Without a compression name a page weighs about 10 MB.
    expect(addImage.mock.calls[0].at(-1)).toBe("FAST");
    expect(addPage).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith(FILENAME);
    expect(captureException).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
    expectRestored(element);
  });

  test("a paper longer than a page goes on to the next, with nothing left out", async () => {
    mountHiddenElement();
    const drawImage = vi.fn();
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as null);
    const data = vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/png;base64,BBBB");
    // One dot is one millimetre here: 400 mm of paper, 285 on the first page.
    html2canvas.mockResolvedValue({ width: 210, height: 400, toDataURL: () => "whole" });

    await expect(downloadElementAsPdf(ID, FILENAME)).resolves.toBe(true);

    expect(addPage).toHaveBeenCalledTimes(1);
    expect(addImage.mock.calls.map(([, , x, y, width, height]) => [x, y, width, height])).toEqual([
      [0, 0, 210, 285],
      [0, 12, 210, 115],
    ]);
    expect(drawImage.mock.calls.map(([, , top, , height]) => [top, height])).toEqual([[0, 285], [285, 115]]);
    context.mockRestore();
    data.mockRestore();
  });
});
