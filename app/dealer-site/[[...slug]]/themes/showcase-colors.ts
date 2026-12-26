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

/** Keep the dealer hue and adjust only colors that cannot be read on the theme surface. */
function readableShade(value: string | undefined, fallback: string, dark: boolean) {
  const { fill } = accentColors(value, fallback, []);
  const surface = luminance(dark ? "#222" : "#f1f5f9");
  const digits = fill.length === 4 ? fill.slice(1).replace(/./g, "$&$&") : fill.slice(1);
  const channels = [0, 2, 4].map(offset => Number.parseInt(digits.slice(offset, offset + 2), 16));
  const target = dark ? 255 : 0;
  for (let step = 0; step <= 20; step++) {
    const shade = "#" + channels.map(channel =>
      Math.round(channel + (target - channel) * step / 20).toString(16).padStart(2, "0")
    ).join("");
    if (contrast(luminance(shade), surface) >= 4.5) return shade;
  }
  return dark ? "#ffffff" : "#000000";
}

export function themeAccents(template: string, primary = "#0f172a", secondary = "#f97316") {
  const dark = template === "prestige";
  if (!dark && !["modern-showroom", "classic-inventory", "premium-minimal", "velocity", "avant"].includes(template)) {
    return { primary, secondary };
  }
  return {
    primary: readableShade(primary, "#0f172a", dark),
    secondary: readableShade(secondary, "#f97316", dark),
  };
}
