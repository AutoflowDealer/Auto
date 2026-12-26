// Jordan electronic vehicle licence: detect the inner grid, not the page boundary.
// No whole-page text fallback. The first two rows, QR and insurance rows are never recognized.
type PixelPlane = Pick<ImageData, "width" | "height" | "data">;
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export function vehicleCells({ width, height, data }: PixelPlane) {
  const lines: Array<{ x: number; y: number; end: number }> = [];
  for (let y = 1; y < height; y++) {
    let start = -1,
      end = 0,
      count = 0,
      run = 0;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (data[i] + data[i + 1] + data[i + 2] > 495 || data[i + 3] < 200)
        continue;
      if (x - end > width * 0.014) run = x;
      end = x;
      if (end - run > count) {
        start = run;
        count = end - run;
      }
    }
    if (count < width * 0.57 || count < (end - start) * 0.73) continue;
    const last = lines.at(-1);
    if (last && y - last.y < Math.max(3, width * 0.008)) continue;
    lines.push({ x: start, y, end: start + count });
  }
  // Consecutive full-width rules immediately above and below the owner and address rows.
  for (let i = 0; i + 4 < lines.length; i++) {
    const a = lines[i],
      b = lines[i + 1],
      c = lines[i + 2];
    const widthAt = (line: typeof a) => line.end - line.x;
    const w = widthAt(b);
    const unit = w / 562;
    if (
      Math.abs((b.y - a.y) / unit - 23) > 3 ||
      Math.abs((c.y - b.y) / unit - 24) > 3
    )
      continue;
    if (Math.max(Math.abs(a.x - b.x), Math.abs(widthAt(c) - w)) > 10 * unit)
      continue;
    const aligned = (dy: number) =>
      lines.some((l) => Math.abs(l.y - a.y - unit * dy) <= 4 * unit);
    if (![354, 385].every(aligned)) continue;
    const cell = (x: number, y: number, cw: number, ch: number): Box => ({
      x: Math.round(b.x + x * unit),
      y: Math.round(c.y + (y - 46) * unit),
      w: Math.round(cw * unit),
      h: Math.round(ch * unit),
    });
    return {
      make: cell(260, 49, 153, 20),
      model: cell(4, 49, 122, 20),
      color: cell(273, 73, 126, 22),
      year: cell(260, 127, 153, 24),
      vin: cell(260, 217, 153, 22),
      plate: cell(4, 168, 122, 24),
      fuel: cell(17, 254, 92, 22),
      seats: cell(36, 285, 58, 20),
      engine: cell(260, 245, 153, 21),
    };
  }
  return null;
}
