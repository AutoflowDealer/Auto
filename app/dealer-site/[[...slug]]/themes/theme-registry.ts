import { BLOOM_WEBSITE_TEMPLATE_ID } from "@/lib/website/websiteTemplates";
import { AvantTheme } from "./avant-theme";
import { BloomShowroomTheme } from "./bloom-showroom-theme";
import { KineticLuxuryTheme, KineticModernEvTheme, KineticSalesTheme } from "./kinetic-themes";
import { PrestigeTheme } from "./prestige-theme";
import {
  AtlasRallyTheme,
  CarbonTrackTheme,
  CinemaNoirTheme,
  ConciergeEditorialTheme,
  DesertGrandTourerTheme,
  GlassHorizonTheme,
  LucentStudioTheme,
  NeonGridTheme,
  ObsidianAtelierTheme,
  PearlMajlisTheme,
  PixelShowroomTheme,
  PrismMotionTheme,
  SolarisBayTheme,
  TorqueLabTheme,
  VelocityCommandTheme,
} from "./showcase-themes";
import { VelocityTheme } from "./velocity-theme";

export const PREMIUM_THEME_COMPONENTS = {
  prestige: PrestigeTheme,
  velocity: VelocityTheme,
  avant: AvantTheme,
  "obsidian-atelier": ObsidianAtelierTheme,
  "desert-grand-tourer": DesertGrandTourerTheme,
  "velocity-command": VelocityCommandTheme,
  "lucent-studio": LucentStudioTheme,
  "concierge-editorial": ConciergeEditorialTheme,
  "neon-grid": NeonGridTheme,
  "cinema-noir": CinemaNoirTheme,
  "atlas-rally": AtlasRallyTheme,
  "glass-horizon": GlassHorizonTheme,
  "torque-lab": TorqueLabTheme,
  "pearl-majlis": PearlMajlisTheme,
  "prism-motion": PrismMotionTheme,
  "carbon-track": CarbonTrackTheme,
  "solaris-bay": SolarisBayTheme,
  "pixel-showroom": PixelShowroomTheme,
  "kinetic-luxury": KineticLuxuryTheme,
  "kinetic-ev": KineticModernEvTheme,
  "kinetic-sales": KineticSalesTheme,
  [BLOOM_WEBSITE_TEMPLATE_ID]: BloomShowroomTheme,
};
