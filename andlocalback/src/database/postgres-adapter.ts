import { PrismaPg } from "@prisma/adapter-pg";

/* Prisma 7 se conecta con el driver de Node. Sus tiempos por defecto esperan
   sin límite: se fijan para fallar pronto si la base no responde. */
const POOL = { max: 10, connectionTimeoutMillis: 10_000, idleTimeoutMillis: 300_000 } as const;

export function postgresAdapter(connectionString: string): PrismaPg {
  return new PrismaPg({ connectionString, ...POOL });
}
