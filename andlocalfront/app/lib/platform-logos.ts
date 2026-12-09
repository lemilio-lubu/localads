import type { AdvertisingPlatform } from "../design-system/types";

/* El único sitio que decide qué logo de cada plataforma se pinta. TikTok trae
   dos: la nota blanca, para sus propias superficies oscuras (su tarjeta, su
   botón de activar), y la negra, para fondos claros, donde la blanca casi
   desaparece. Meta y Google sirven en ambos. Cada pantalla conserva sus
   medidas; aquí solo se elige el archivo. */
export type LogoBackground = "claro" | "oscuro";

const logos: Record<AdvertisingPlatform, Record<LogoBackground, string>> = {
  meta: { claro: "/figma/meta.svg", oscuro: "/figma/meta.svg" },
  google: { claro: "/figma/google.svg", oscuro: "/figma/google.svg" },
  tiktok: { claro: "/figma/tiktok-modal.svg", oscuro: "/figma/tiktok.svg" },
};

export function platformLogo(platform: AdvertisingPlatform | Uppercase<AdvertisingPlatform>, background: LogoBackground = "claro"): string {
  return logos[platform.toLowerCase() as AdvertisingPlatform][background];
}
