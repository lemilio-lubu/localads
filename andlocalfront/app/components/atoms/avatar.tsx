import Image from "next/image";
import styles from "./avatar.module.css";

const tones = 5;

/* Las formas societarias no cuentan: «Bogati S.A.» daba «BS», igual que
   su sucursal «Bogati Sur». */
const legalForms = new Set(["S", "A", "C", "SA", "SAS", "CIA", "CÍA", "LTDA", "EP"]);

/* «Comercial Andina» → CA; una sola palabra, sus dos primeras letras. */
function initialsOf(name: string) {
  const all = name.match(/[\p{L}\p{N}]+/gu) ?? [];
  const meaningful = all.filter((word) => !legalForms.has(word.toUpperCase()));
  const words = meaningful.length ? meaningful : all;
  const letters = words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

/* Mismo nombre, mismo color siempre. La tarjeta de una sucursal en el mazo
   usa el mismo tono, en oscuro. */
export function toneOf(name: string) {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
  return (hash % tones) + 1;
}

/** Foto o logo; sin él, las iniciales. Decorativo: el nombre va escrito al lado. */
export default function Avatar({ name, src = null, size = "regular" }: { name: string; src?: string | null; size?: "regular" | "large" }) {
  return <span className={styles.avatar} data-size={size} data-tone={toneOf(name)} data-image={src ? "" : undefined} aria-hidden="true">
    {src ? <Image src={src} alt="" width={256} height={256} unoptimized /> : initialsOf(name)}
  </span>;
}
