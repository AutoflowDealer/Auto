// WCAG 2.2 relative luminance for opaque sRGB dealer colors.
function luminance(hex: string): number {
  const digits = hex.length === 4 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1);
  function channel(offset: number) {
    const value = Number.parseInt(digits.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4);
}

function contrast(a: number, b: number) {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function accentColors(input: string | undefined, fallback: string, surfaces: string[]) {
  const candidate = input?.trim() ?? "";
  const fill = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(candidate) ? candidate : fallback;
  const level = luminance(fill);
  const readable = (color: string) => surfaces.every(bg => contrast(luminance(color), luminance(bg)) >= 4.5);
  return {
    fill,
    onFill: contrast(level, 1) >= 4.5 ? "#fff" : "#000",
    text: [fill, fallback].find(readable) ?? "var(--wf-text)",
  };
}
