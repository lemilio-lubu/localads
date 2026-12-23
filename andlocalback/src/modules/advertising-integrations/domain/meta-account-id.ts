/* Id canónico de una cuenta publicitaria de Meta: «act_» + dígitos. Se guarda
   como texto: los ids de Meta superan el entero seguro de JS y un Number los
   redondearía. Se aceptan también los dígitos sueltos (como los muestra el
   Administrador de anuncios); nada más. */
const PATTERN = /^(?:act_)?(\d{1,20})$/;

export function normalizeMetaAccountId(value: string): string | null {
  const match = PATTERN.exec(value.trim());
  return match ? `act_${match[1]}` : null;
}
