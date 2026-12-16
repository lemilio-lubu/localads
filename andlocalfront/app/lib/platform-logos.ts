import type { AdvertisingPlatform } from "../design-system/types";

export type LogoBackground = "claro" | "oscuro";

const logos: Record<AdvertisingPlatform, Record<LogoBackground, string>> = {
  meta: { claro: "/figma/meta.svg", oscuro: "/figma/meta.svg" },
  google: { claro: "/figma/google.svg", oscuro: "/figma/google.svg" },
  tiktok: { claro: "/figma/tiktok-modal.svg", oscuro: "/figma/tiktok.svg" },
};

export function platformLogo(platform: AdvertisingPlatform | Uppercase<AdvertisingPlatform>, background: LogoBackground = "claro"): string {
  return logos[platform.toLowerCase() as AdvertisingPlatform][background];
}
