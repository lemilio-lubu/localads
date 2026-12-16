# Proyecto de prueba Andlocal

Aplicación local compuesta por:

- `andlocalfront`: portal web en Next.js.
- `andlocalback`: API en NestJS con Prisma y PostgreSQL.

## Requisitos

- Node.js 20 o superior.
- npm 10 o superior.
- Dos terminales disponibles: una para el backend y otra para el frontend.

El backend requiere una base PostgreSQL configurada en `DATABASE_URL`.

Para Railway, configura `andlocalback` como directorio raíz del servicio backend y, en **Settings → Deploy**, el pre-deploy `npm run db:migrate` (aplica las migraciones de PostgreSQL antes de iniciar la API) y el healthcheck `/api/v1/health`. Añade también las variables `JWT_ACCESS_SECRET`, `MFA_ENCRYPTION_KEY`, `FRONTEND_ORIGIN` y las credenciales `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` y `R2_REGION=auto` en el servicio backend. Los detalles están en [andlocalback/README.md](andlocalback/README.md#despliegue-en-railway).

## 1. Preparar y levantar el backend

Desde una terminal PowerShell ubicada en la raíz del proyecto:

```powershell
cd .\andlocalback
Copy-Item .env.example .env -ErrorAction SilentlyContinue
npm install
npx prisma generate
npm run prisma:deploy
npm run prisma:seed
npm run start:dev
```

El backend queda disponible en:

- API: <http://localhost:3001/api/v1>
- Los comprobantes se consultan mediante `/api/v1/files/receipts/:receiptId/content` y requieren autenticacion; el directorio de archivos no es publico. La ruta por nombre se mantiene solo por compatibilidad temporal.

El comando de seed crea cuentas PREPAGO y POSTPAGO con campañas META y GOOGLE activas. El respaldo de la base SQLite anterior está en `andlocalback/prisma/dev.db.sqlite-backup-20261006`; no se carga automáticamente en PostgreSQL.

## 2. Preparar y levantar el frontend

Sin detener el backend, abre una segunda terminal PowerShell desde la raíz:

```powershell
cd .\andlocalfront
Copy-Item .env.example .env.local -ErrorAction SilentlyContinue
npm install
npm run dev
```

Abre <http://localhost:3000> en el navegador.

## Accesos de demostración

| Perfil | Correo | Contraseña | Sección inicial |
|---|---|---|---|
| Cliente prepago | `prepago@andlocal.test` | `1234` | `/prepago` |
| Cliente pospago | `pospago@andlocal.test` | `1234` | `/flex` |
| Empresa con dos sucursales (Grupo Demo: Demo Norte prepago y Demo Sur pospago) | `empresa@andlocal.test` | `1234` | `/prepago` |
| Gestor | `gestor@andlocal.test` | `1234` | `/admin/clientes` |
| Administrador | `admin@andlocal.test` | `1234` | `/admin/clientes` |

Todos entran con su correo. En la pantalla de inicio de sesión, los accesos rápidos (`prepago`, `pospago`, `empresa`, `gestor`, `admin`) rellenan estos datos. Se ven con `next dev`; en una compilación solo aparecen si se compila con `NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS=true`, y cambiar la variable después no tiene efecto sin volver a compilar.

`npm run prisma:seed` en `andlocalback` crea estas cuentas y, si se vuelve a correr, devuelve la demo a su estado: nombres, RUC, tipo de cuenta, plazos, gestor y accesos. No reactiva las plataformas que se dieron de baja.

Las cuentas del equipo creadas antes de este cambio tienen un usuario que no es un correo (por ejemplo `admin`). Siguen entrando con él hasta que se les ponga un correo desde **Equipo**; en esa ficha aparece una pista en las cuentas que aún no lo tienen. El administrador inicial (`prisma/bootstrap-admin.cjs`) se crea ahora con un correo en `BOOTSTRAP_ADMIN_USERNAME`.

**Solo para desarrollo.** Esos accesos se ven con `npm run dev` y no existen en ninguna compilación de producción (`npm run build`): ni el apartado, ni los correos de prueba, ni la clave `1234` llegan al navegador. Para mostrarlos en un entorno compilado (una demo o un staging) hay que compilar con `NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS=true`; Next fija esa variable al compilar, así que cambiarla después no tiene efecto sin volver a compilar. Ocultar los accesos no protege nada por sí solo: en producción no se debe ejecutar el seed, y las cuentas demo (con clave `1234`) no deben existir en su base.

El módulo administrativo de transacciones se encuentra en <http://localhost:3000/admin/transacciones>.

> Las credenciales anteriores son exclusivamente de demostracion. Deben sustituirse antes de publicar el sistema.

## Autenticacion

El inicio de sesion entrega un JWT de acceso de corta duracion. El frontend lo conserva solamente en memoria. El refresh token se guarda en una cookie `HttpOnly`, rota en cada renovacion y nunca se expone a JavaScript. La reutilizacion de un refresh token revocado invalida toda su familia de sesiones.

Los endpoints de cliente y administrador validan el rol y obtienen `clientId`, `accountId` y `administratorId` del JWT; no confian en identificadores enviados por el navegador.

## Puertos y variables de entorno

| Servicio | Puerto predeterminado | Variable |
|---|---:|---|
| Frontend | `3000` | Puerto predeterminado de Next.js |
| Backend | `3001` | `PORT` en `andlocalback/.env` |

Variables principales:

```dotenv
# andlocalback/.env
PORT=3001
FRONTEND_ORIGIN=http://localhost:3000
DATABASE_URL="postgresql://USER:PASSWORD@HOST:PORT/DATABASE?schema=public"
JWT_ACCESS_SECRET=reemplazar-por-un-secreto-aleatorio-de-al-menos-32-caracteres
```

```dotenv
# andlocalfront/.env.local
NEXT_PUBLIC_API_URL=http://localhost:3001/api/v1
NEXT_PUBLIC_WS_URL=http://localhost:3001/transactions
NEXT_PUBLIC_PREPAID_ACCOUNT_ID=account-prepaid-001
NEXT_PUBLIC_POSTPAID_ACCOUNT_ID=account-postpaid-001
# Opcional: mostrar los accesos de prueba del login en una compilación (en desarrollo ya se ven)
# NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS=true
```

Si cambias un puerto, actualiza también `FRONTEND_ORIGIN` o `NEXT_PUBLIC_API_URL` según corresponda.

## Verificaciones

Backend:

```powershell
cd .\andlocalback
npm test
npm run typecheck
npm run build
```

`npm test` (Vitest) no comprueba tipos y `npm run build` solo compila `src/`, así que sin `npm run typecheck` los tests se desalinean del código en silencio: un puerto gana un método o un campo pasa a obligatorio y los dobles de prueba siguen en verde sin cumplir el contrato. Al cambiar un puerto, una vista o un comando, actualiza sus dobles en `test/` en el mismo cambio. `rootDir: ./src` vive en `tsconfig.build.json`; `tsconfig.json` (el del editor) incluye `src/` y `test/`.

Frontend:

```powershell
cd .\andlocalfront
npm run lint
npm run build
```

## Comandos útiles

Aplicar migraciones pendientes y volver a cargar los datos demo:

```powershell
cd .\andlocalback
npx prisma migrate deploy
npm run prisma:seed
```

Consultar si los puertos están ocupados:

```powershell
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 3000,3001 }
```

Para detener cualquiera de los servidores iniciados en primer plano, usa `Ctrl+C` en su terminal.

## Problemas frecuentes

- **El frontend muestra errores de conexión:** confirma que el backend esté ejecutándose en el puerto `3001`.
- **El puerto ya está ocupado:** detén el proceso anterior o configura otro puerto y actualiza las variables relacionadas.
- **Prisma no reconoce cambios del esquema:** ejecuta nuevamente `npx prisma generate` y `npx prisma migrate deploy`.
- **No aparecen datos demo:** ejecuta `npm run prisma:seed` dentro de `andlocalback`.

## Verificaciones administrativas

`GET /api/v1/admin/verifications` acepta `scope=ALL|REVIEW|APPROVED|REJECTED`, busqueda, filtros y paginacion en servidor. Las decisiones generan auditoria inmutable y reservan de forma unica el checksum y la referencia bancaria normalizada.

## Actualizaciones en tiempo real

El backend expone el namespace Socket.IO `http://localhost:3001/transactions`. Los módulos de transacciones del administrador y de facturas del cliente se suscriben automáticamente; las creaciones, aprobaciones, rechazos, nuevos comprobantes y cambios a procesamiento aparecen sin recargar la página.
