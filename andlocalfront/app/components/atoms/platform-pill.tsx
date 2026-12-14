import Image from "next/image";
import type { AdvertisingPlatform } from "../../design-system/types";
import styles from "./platform-pill.module.css";
import { platformLogo } from "../../lib/platform-logos";

type PlatformPillProps = {
  platform: AdvertisingPlatform;
  size?: "compact" | "regular" | "filter";
  /** Solo para `size="filter"`: una pastilla que filtra esta encendida o
      apagada. En las filas la pastilla es una etiqueta, no un control, y
      siempre va a color — por eso el valor por defecto es `true`. */
  active?: boolean;
  collapsible?: boolean;
};

const logos: Record<AdvertisingPlatform, { src: string; width: number; height: number }> = {
  meta: { src: platformLogo("meta"), width: 16, height: 11 },
  google: { src: platformLogo("google"), width: 12, height: 13 },
  tiktok: { src: platformLogo("tiktok"), width: 11, height: 12 },
};

export default function PlatformPill({ platform, size = "regular", active = true, collapsible = false }: PlatformPillProps) {
  const logo = logos[platform];
  const idle = size === "filter" && !active;
  return (
    <span className={`${styles.pill} ${styles[platform]} ${styles[size]} ${idle ? styles.idle : ""} ${collapsible ? styles.collapsible : ""}`} title={collapsible ? platform : undefined}>
      {size !== "regular" && <span className={styles.logo}><Image src={logo.src} alt="" width={logo.width} height={logo.height} /></span>}
      <span className={styles.name}>{platform}</span>
    </span>
  );
}
