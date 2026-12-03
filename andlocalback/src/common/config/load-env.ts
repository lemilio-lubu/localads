import { existsSync } from "node:fs";

/* En local, la configuración vive en .env (antes lo leía el cliente de Prisma).
   Va lo primero en main.ts: hay módulos que leen el entorno al importarse. Lo
   que ya esté en el entorno manda, así que en un despliegue no cambia nada. */
if (existsSync(".env")) process.loadEnvFile(".env");
