import Image from "next/image";
import styles from "./brand-logo.module.css";

type BrandLogoProps = {
  /* La edición es lo que el usuario es, no el portal donde está: admin y
     gestor comparten pantallas pero no son lo mismo. */
  edition?: "pre" | "pos" | "empresa" | "admin" | "gestor";
  size?: "regular" | "compact";
};

/* En pantalla va resumida; el nombre completo es para quien usa lector. */
const editionName = { pre: "prepago", pos: "pospago", empresa: "empresa", admin: "admin", gestor: "gestor" } as const;

export default function BrandLogo({ edition, size = "regular" }: BrandLogoProps) {
  return (
    <div className={`${styles.logo} ${size === "compact" ? styles.compact : ""}`} data-edition={edition} aria-label={`AND Local Ads${edition ? ` ${editionName[edition]}` : ""}`}>
      <span className={styles.brandMark}>
        <Image src="/figma/logo-and.svg" alt="AND" width={71} height={39} priority />
        <Image src="/figma/logo-localads.svg" alt="Local Ads" width={77} height={37} priority />
      </span>
      {edition && (
        <>
          <span className={styles.divider} aria-hidden="true" />
          <strong>{edition}</strong>
        </>
      )}
    </div>
  );
}
