import { cn } from "@/lib/utils";

/** Silhouettes from the approved design (SCRUM-1191): body, windows, front and rear wheel. */
const SHAPES = {
  mini: {
    body: "M18 38C16 31 18 25 25 22L36 19C42 9 51 5 64 5C80 5 91 7 96 14C100 20 102 27 102 33C102 36 101 38 99 38Z",
    windows: "M43 19.5C48 12 54 9.5 62 9.5V19.5ZM66 9.5C77 9.5 86 10.5 90 17L91 19.5H66Z",
    wheels: [37, 85],
  },
  box: {
    body: "M17 38C15 31 16 25 22 22.5L33 20L41 9C43 6 46 5 50 5H92C98 5 100 8 101 13L103 30C103 35 102 38 99 38Z",
    windows: "M41 19.5L47 11C48 9.8 49 9.5 51 9.5H63V19.5ZM67 9.5H90C93 9.5 94.5 11 95 14L96 19.5H67Z",
    wheels: [36, 85],
  },
  hatch: {
    body: "M8 38C6 31 8 26 16 24L34 21C43 11 52 7 66 7C84 7 96 9 103 16C108 21 112 27 112 33C112 36 111 38 109 38Z",
    windows: "M42 21C49 14 56 11.5 64 11.5V21ZM68 11.5C80 11.5 90 12.5 97 20L98 21H68Z",
    wheels: [30, 92],
  },
} as const;

export type CarShapeName = keyof typeof SHAPES;
const NAMES = ["mini", "box", "hatch"] as const satisfies readonly CarShapeName[];

/** Any start value works; this one spreads common models evenly over the three shapes. */
const HASH_START = 1093;

/**
 * AutoFlow stores no body type, so the silhouette is a mark that tells cars
 * apart, not a drawing of the car: the same model always gets the same shape,
 * and a car with no recorded name gets the plain one. The name beside it is what
 * says which car it is.
 */
export function carShapeFor(car: { make: string; model: string } | null | undefined): CarShapeName {
  const name = (car?.model?.trim() || car?.make?.trim() || "").toLowerCase();
  if (!name) return "mini";
  let hash = HASH_START;
  for (const letter of name) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) >>> 0;
  return NAMES[(hash >>> 7) % NAMES.length];
}

export type CarTone = "sold" | "waiting" | "past" | "pastStrong" | "outline" | "late" | "idle";

/** Windows and wheel rims take the surface behind the car, set by a parent as `--car-surface`. */
const SURFACE = "fill-(--car-surface,var(--show-page))";
const RIM = "stroke-(--car-surface,var(--show-page)) [stroke-width:3]";
const TONES: Record<CarTone, { body: string; windows: string; wheels: string }> = {
  sold: { body: "fill-(--show-accent)", windows: SURFACE, wheels: `fill-(--show-wheel) ${RIM}` },
  waiting: {
    body: "fill-(--show-wait) stroke-(--show-accent) [stroke-width:1.5]",
    windows: "fill-(--show-wait-window)",
    wheels: `fill-(--show-accent-text) ${RIM}`,
  },
  past: { body: "fill-(--show-past)", windows: SURFACE, wheels: `fill-(--show-past) ${RIM}` },
  pastStrong: { body: "fill-(--show-past-strong)", windows: SURFACE, wheels: `fill-(--show-past-strong) ${RIM}` },
  outline: {
    body: "fill-none stroke-(--show-outline) [stroke-dasharray:4_4] [stroke-width:1.4]",
    windows: "fill-none",
    wheels: `${SURFACE} stroke-(--show-outline) [stroke-dasharray:4_4] [stroke-width:1.4]`,
  },
  late: { body: "fill-(--show-amber)", windows: SURFACE, wheels: `fill-(--show-wheel) ${RIM}` },
  idle: { body: "fill-(--show-idle)", windows: SURFACE, wheels: `fill-(--show-idle) ${RIM}` },
};

/** One car, pointing in the reading direction. Decorative: its owner supplies the words. */
export function CarShape({ shape, tone, className }: Readonly<{
  shape: CarShapeName;
  tone: CarTone;
  className?: string;
}>) {
  const { body, windows, wheels } = SHAPES[shape];
  const paint = TONES[tone];
  return (
    <svg
      viewBox="0 0 120 48"
      aria-hidden="true"
      focusable="false"
      data-car={tone}
      className={cn("block h-auto w-full overflow-visible ltr:-scale-x-100", className)}
    >
      <path d={body} className={paint.body} />
      <path d={windows} className={paint.windows} />
      {wheels.map((cx) => (
        <circle key={cx} cx={cx} cy="37.5" r="8.5" className={paint.wheels} />
      ))}
    </svg>
  );
}

/** What a colour means is its page's to say. */
const MARK_TONES = { accent: "fill-(--show-accent)", amber: "fill-(--show-amber)", idle: "fill-(--show-idle)" } as const;
type MarkProps = Readonly<{ tone: keyof typeof MARK_TONES }>;

export function BillShape({ tone }: MarkProps) {
  return (
    <svg
      viewBox="0 0 16 20"
      aria-hidden="true"
      focusable="false"
      data-bill={tone}
      className={cn("block w-3.5", MARK_TONES[tone])}
    >
      <path fillRule="evenodd" d="M2 1H14V19L11 17L8 19L5 17L2 19ZM5 5.5V7.5H11V5.5ZM5 10V12H11V10Z" />
    </svg>
  );
}

export function PersonShape({ tone }: MarkProps) {
  return (
    <svg
      viewBox="0 0 16 20"
      aria-hidden="true"
      focusable="false"
      data-person={tone}
      className={cn("block w-3.5", MARK_TONES[tone])}
    >
      <circle cx="8" cy="5" r="4" />
      <path d="M1 19C1 13.5 4 11 8 11S15 13.5 15 19Z" />
    </svg>
  );
}
