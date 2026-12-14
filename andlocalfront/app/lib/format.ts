/**
 * Formato de presentación compartido por las listas de transacciones del
 * portal de cliente y del de admin. Vivían duplicados: el vencimiento se
 * redactaba solo en «tus facturas», así que el mismo dato se leía distinto —
 * o no se leía — según quién mirara la misma transacción.
 */

const moneyFormat = new Intl.NumberFormat("es-CO", { style: "currency", currency: "USD", minimumFractionDigits: 2 });
const dateTimeFormat = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const percentFormat = new Intl.NumberFormat("es-CO", { maximumFractionDigits: 2 });
const dayFormat = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" });
const calendarDayFormat = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" });
const clockFormat = new Intl.DateTimeFormat("es-CO", { hour: "2-digit", minute: "2-digit" });

export const formatAmount = (value: number) => moneyFormat.format(value);
export const formatDateTime = (value: string) => dateTimeFormat.format(new Date(value));
export const formatDay = (value: string) => dayFormat.format(new Date(value));
/** Fecha sin hora, como la que lee el OCR del comprobante (llega a medianoche UTC):
    se lee en UTC para que en Ecuador no se corra al día anterior. */
export const formatCalendarDay = (value: string) => calendarDayFormat.format(new Date(value));
/** Hora de la ultima carga, para la meta de lista. Estaba declarada identica
    en cuatro pantallas: facturas, transacciones, verificaciones y activaciones. */
export const formatClock = (value: Date) => clockFormat.format(value);
/** Tasas en fraccion (0.05) a porcentaje legible. Estaba escrito dos veces, con
    dos redondeos distintos, en recargar y en el detalle de transacciones. */
export const formatPercent = (rate: number) => `${percentFormat.format(rate * 100)}%`;

/** Días entre hoy y el vencimiento, por día natural, para que «vence hoy» sea hoy. */
export function daysUntil(value: string) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(value); end.setHours(0, 0, 0, 0);
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

/* El plazo es una cuenta atrás hasta el pago abierto más antiguo; sin deuda
   abierta no hay nada que descontar y se muestra el plazo acordado. */
export function remainingLabel(days: number) {
  if (days > 1) return `${days} días`;
  if (days === 1) return "1 día";
  if (days === 0) return "vence hoy";
  const late = Math.abs(days);
  return `vencido hace ${late} ${late === 1 ? "día" : "días"}`;
}

/** El backend da la fecha; el texto en días es cálculo de presentación, no de negocio. */
export function dueLabel(dueDate: string) {
  const days = daysUntil(dueDate);
  if (days > 1) return `vence en ${days} días · ${formatDay(dueDate)}`;
  if (days === 1) return `vence mañana · ${formatDay(dueDate)}`;
  if (days === 0) return `vence hoy · ${formatDay(dueDate)}`;
  const overdue = Math.abs(days);
  return `venció hace ${overdue} ${overdue === 1 ? "día" : "días"} · ${formatDay(dueDate)}`;
}

/** El guion de «sin dato». Los dos modales de detalle lo escribian a mano junto
    a su propio formateador, que era el motivo de que existieran esas copias. */
export const NO_DATA = "—";
export const formatAmountOr = (value: number | null | undefined) => (value == null ? NO_DATA : formatAmount(value));
export const formatDateTimeOr = (value: string | null | undefined) => (value ? formatDateTime(value) : NO_DATA);

/** «hace 5 min», «hace 3 h», «ayer» o la fecha: para avisos, donde importa
    lo reciente que es, no la hora exacta. */
export function formatAgo(value: string, now = Date.now()) {
  const minutes = Math.floor((now - new Date(value).getTime()) / 60_000);
  if (minutes < 1) return "ahora";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return hours < 48 ? "ayer" : formatDay(value);
}

/* El número lleva el código completo de la transacción y bajo el círculo se
   partía en cinco líneas. Se muestra hasta el primer tramo del código; el
   completo queda en el title y dentro del PDF. */
export function shortInvoiceNumber(number: string): string {
  const parts = number.split("-");
  return parts.length > 3 ? `${parts.slice(0, 3).join("-")}…` : number;
}

/* Igual con el nombre del comprobante: se recorta el nombre y se conserva la
   extensión, que dice qué tipo de archivo es. */
export function shortFileName(name: string, keep = 14): string {
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && name.length - dot <= 6 ? name.slice(dot) : "";
  const base = extension ? name.slice(0, dot) : name;
  return base.length > keep ? `${base.slice(0, keep).trimEnd()}…${extension}` : name;
}
