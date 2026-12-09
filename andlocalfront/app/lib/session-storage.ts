/* sessionStorage sin sorpresas: si el navegador bloquea los datos del sitio,
   acceder a él lanza SecurityError. Leer devuelve null y escribir no hace
   nada, así una pantalla nunca se cae por un recuerdo de la sesión. */
export function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeSession(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento, solo se pierde el recuerdo (p. ej. volver a contar).
  }
}
