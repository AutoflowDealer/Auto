import * as Sentry from "@sentry/nextjs";
import type { jsPDF } from "jspdf";
import { keptParts, pageEnds } from "./paperPages";

/** In millimetres. The margin is for the edges where one page ends and the next begins. */
const A4_HEIGHT = 297;
const PAGE_MARGIN = 12;

/**
 * html2canvas 1.4.1 finds a font's baseline by putting an image beside a text in a hidden box of
 * the page. Our CSS reset makes images blocks, so its image drops under the text and every line is
 * drawn too low, over the rule beneath it. This keeps that one image in line while it draws.
 */
const BASELINE_CSS = 'body > div[style*="visibility: hidden"][style*="white-space: nowrap"] > img { display: inline !important; }';

/** Without a compression name jsPDF stores the picture raw: about 10 MB a page. */
function addPicture(pdf: jsPDF, picture: HTMLCanvasElement, top: number, width: number, dotsPerMm: number) {
  pdf.addImage(picture.toDataURL("image/png"), "PNG", 0, top, width, picture.height / dotsPerMm, undefined, "FAST");
}

/** One page's strip of the drawn paper. */
function pieceOf(paper: HTMLCanvasElement, start: number, end: number): HTMLCanvasElement {
  const piece = document.createElement("canvas");
  piece.width = paper.width;
  piece.height = Math.max(1, Math.round(end - start));
  const context = piece.getContext("2d");
  if (!context) throw new Error("The page could not be drawn");
  context.drawImage(paper, 0, start, paper.width, piece.height, 0, 0, piece.width, piece.height);
  return piece;
}

/**
 * Converts a hidden, print-styled DOM element (id={elementId}) into an A4 PDF
 * (one page, or more when it is longer) and triggers a browser download. Shared by every
 * HTML-based document template in the app (quotes, receipt vouchers, ...)
 * so the html2canvas/jsPDF plumbing lives in exactly one place.
 *
 * Returns false on any failure so callers show their own generic message; the
 * technical error is logged and reported here, never shown to the user.
 */
export async function downloadElementAsPdf(elementId: string, filename: string): Promise<boolean> {
  const element = document.getElementById(elementId);
  if (!element) {
    console.error(`[htmlToPdf] element not found: ${elementId}`);
    return false;
  }

  const baseline = document.createElement("style");
  baseline.textContent = BASELINE_CSS;
  try {
    document.head.append(baseline);
    element.classList.remove("hidden");
    element.style.position = "absolute";
    element.style.left = "-9999px";
    element.style.top = "-9999px";
    element.style.display = "block";

    const { default: html2canvas } = await import("html2canvas");
    const { jsPDF } = await import("jspdf");

    const kept = keptParts(element);
    const paperHeight = element.getBoundingClientRect().height;
    const canvas = await html2canvas(element, { scale: 2, useCORS: true });
    const pdf = new jsPDF("p", "mm", "a4");
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const dotsPerMm = canvas.width / pdfWidth;
    const scale = paperHeight ? canvas.height / paperHeight : 1;
    const parts = kept.map(({ top, bottom }) => ({ top: top * scale, bottom: bottom * scale }));
    // The paper's own bottom margin alone does not make another page.
    const contentEnd = Math.min(canvas.height, parts.length ? Math.max(...parts.map(({ bottom }) => bottom)) : canvas.height);
    const ends = pageEnds(
      contentEnd,
      { first: (A4_HEIGHT - PAGE_MARGIN) * dotsPerMm, next: (A4_HEIGHT - 2 * PAGE_MARGIN) * dotsPerMm },
      parts,
    );
    if (ends.length === 1) {
      addPicture(pdf, canvas, 0, pdfWidth, dotsPerMm);
    } else {
      ends.forEach((end, index) => {
        const start = index ? ends[index - 1] : 0;
        if (index) pdf.addPage();
        addPicture(pdf, pieceOf(canvas, start, end), index ? PAGE_MARGIN : 0, pdfWidth, dotsPerMm);
      });
    }
    pdf.save(filename);
    return true;
  } catch (error: unknown) {
    console.error(`[htmlToPdf] PDF generation failed for #${elementId}`, error);
    Sentry.captureException(error, { tags: { source: "htmlToPdf", elementId } });
    return false;
  } finally {
    baseline.remove();
    element.style.display = "";
    element.style.position = "";
    element.style.left = "";
    element.style.top = "";
    element.classList.add("hidden");
  }
}
