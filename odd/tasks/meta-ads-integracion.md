# Integración Meta Ads y control inteligente de presupuesto

Objetivo: implementar el ARD-002 ([docs/ard/ARD-002-meta-ads.md](../../docs/ard/ARD-002-meta-ads.md)) sobre el monolito existente sin rehacer recargas ni verificaciones.
Rama: `feat/meta-ads-integracion` · Entrega: `ask-on-risk` (cadena por decidir al superar ~400 líneas) · Pruebas: vitest 4 (back, PostgreSQL real por archivo en `andlocalback/test/support/postgres-test-database.ts`), vitest + Testing Library (front).

## Specs

Cada spec cita el ARD textual; el ARD completo está en `docs/ard/ARD-002-meta-ads.md` y es parte de la especificación.

- **S1 Conectividad (AD-01, §5.3, §15).** "Autorizar una única integración centralizada de Meta y verificar estado." "Token únicamente en backend, rotación, revocación, scopes mínimos y acceso a activos concretos; nunca en Git, URL registrada ni respuesta al cliente." Variables de §5.3 (`META_GRAPH_VERSION`, `META_APP_ID`, `META_BUSINESS_ID`, `META_SYSTEM_USER_ID`, `META_ACCESS_TOKEN_SECRET_REF`, `META_SYNC_INTERVAL_MINUTES=30`, `META_BACKFILL_DAYS=30`, `META_FORECAST_LOOKBACK_DAYS=3`, `META_ALERT_THRESHOLD_DAYS=3`) y flags de §16: "META_READ_ENABLED, META_SPEND_POSTING_ENABLED, META_ALERTS_ENABLED". Endpoint `GET /integrations/meta/status` (Admin).
- **S2 Inventario (AD-02, §6 Paso A/B).** "Descubrir/importar cuentas publicitarias autorizadas, moneda, zona horaria y estado." "El MVP admite importación por IDs o CSV provenientes del inventario de Meta: cada cuenta debe verificarse con el token operativo. Paginar todas las respuestas." "Nuevas cuentas del portafolio se importan como NO_ASIGNADA". IDs externos "como string, no number JS", formato canónico `act_123`. Endpoints `POST /integrations/meta/discover`, `GET /integrations/meta/accounts` (Admin). AC-01, AC-02.
- **S3 Vinculación (AD-03, §7.2, §9).** "Vincular una cuenta Meta con cliente y pauta existente; admitir selección masiva y auditar cambios." "Backend verifica RBAC, propiedad de la pauta, moneda, IDs no duplicados, vigencia de vinculación e incompatibilidades. Nunca inferir cliente por nombre de cuenta." "Guardar vínculo en estado ANALYTICS_ONLY". "Responder resultados por fila (éxito/conflicto/error); declarar si el lote admite éxitos parciales. Operación idempotente: repetir el mismo vínculo devuelve su estado sin duplicarlo." Endpoint `POST /integrations/meta/bindings/bulk`. AC-03, AC-04.
- **S4 Ingesta (AD-04, §10).** "Obtener consumo diario a nivel de cuenta y métricas iniciales por cuenta/campaña." "Backfill analítico inicial 30 días; no debita histórico." "No interpretar error o respuesta incompleta como 0." "Jobs aislados por cuenta; fallo de A no impide sincronizar B." Endpoint `POST /integrations/meta/accounts/:id/sync`. AC-11, AC-15, AC-17.
- **S5 Control presupuestario (AD-05, §7.2 pasos 6-8, §11).** "Contabilizar gasto incremental sin duplicidad, manejar correcciones y corte inicial." "delta = gasto_canónico_actual - consumo_ya_reconocido". "una corrección hacia abajo produce ajuste firmado (no borrar el registro original)". "Si delta = 0 no crear movimiento." Endpoints `activate-billing` y `close`. AC-05, AC-06, AC-07, AC-08, AC-13, AC-14, AC-16.
- **S6 Predicción (AD-06, §12).** "burnRate = (spend D-1 + spend D-2 + spend D-3) / 3", "daysRemaining = saldoOperativo / burnRate" y la tabla de estados EXHAUSTED/CRITICAL/WARNING/HEALTHY/NO_SPEND/INSUFFICIENT_DATA/STALE. "Si el gasto es cero, no inventar días infinitos como valor numérico." Endpoint `GET /pautas/:id/budget-status`. AC-10, AC-12, AC-13.
- **S7 Notificaciones (AD-07, §13).** "Alertar automáticamente a clientes y responsables cuando autonomía <= 3 días." "Notificar al entrar en WARNING/CRITICAL/EXHAUSTED o escalación; no cada 30 minutos. Cerrar episodio al restablecer salud." AC-12, AC-18.
- **S8 Analítica (AD-08, §14).** "Dashboard gerencial y dashboard filtrado por cliente; drill-down por campaña." "No exponer catálogo central al portal cliente." "Etiquetar métricas ausentes como no disponibles, no cero." Endpoints `GET /pautas/:id/advertising-metrics`, `GET /admin/budget-overview`. AC-09.
- **S9 Operación (AD-09, §15).** "Monitorear sincronización, errores, permisos, frescura y reconciliación." "Estado de datos visible (lastSuccessAt, lastAttemptAt, error y freshness). No presentar dato obsoleto como vigente."

### Supuestos (pendientes de confirmar)

- A1: No hay token ni System User de Meta todavía; E1-E3 se construyen contra un conector simulado detrás del puerto `AdvertisingConnector` y un conector Graph real probado contra un servidor falso, igual que `fake-migo-server.ts`.
- A2: Se mantiene `@@unique([clientId, platform])` en `Pauta`: una pauta META por cliente (sucursal) y una cuenta Meta por pauta en MVP.
- A3: `Pauta.externalAccountId` (texto que tipea el cliente) solo se usa para **sugerir** el vínculo; el vínculo lo confirma un administrador.
- A4: Moneda única USD; una cuenta Meta con otra moneda queda bloqueada para activación financiera (AC-14).

### Hallazgos del repo que condicionan el diseño

- `PautaBalanceMovement.transactionDetailId` es obligatorio y único (`schema.prisma:471`): hoy el ledger solo acepta recargas; S5 requiere migración aditiva.
- `Pauta.externalAccountId` no es único: dos pautas pueden apuntar a la misma cuenta Meta (riesgo de doble débito).
- Postpago: `Account.creditUsed` mide recargas adeudadas, no consumo; S5 en postpago necesita decisión de producto.
- No existen cola ni scheduler: el patrón es runner `setInterval` + tabla `OutboxEvent` con SKIP LOCKED.

## Tasks

| ID | Specs | Ruta | Estado | Commit / evidencia |
|---|---|---|---|---|
| T1 | S1, S2 | inline | hecho | `528bc30` (helper de tests: `443b5ed`) |
| T2 | S2, S3 | inline | hecho | `83fba2e`; persistencia 17/17 |
| T3 | S3 (UI admin Integraciones > Meta Ads) | inline | hecho | `c0560f2` (pautas vinculables), `bd791e5` (pantalla); front 1196/1196 |
| T4 | S4, S9 | inline | pendiente | — |
| T5 | S5 (riesgo alto: dinero y migración) | inline + verificador independiente | pendiente | — |
| T6 | S6, S7 | inline | pendiente | — |
| T7 | S8 | inline | pendiente | — |

## Log

- **L1 (19/12/2026, usuario):** "vamoa a implemetar la siguiente funcionalidad" + ARD-002 completo, guardado sin cambios en `docs/ard/ARD-002-meta-ads.md`.
- **L2:** Mapeo del repo (explorador de solo lectura, verificado en `schema.prisma:149-167,468-487`). Ver "Hallazgos". Pronóstico: muy por encima de 400 líneas; entrega `ask-on-risk`. Siguiente paso: confirmar el primer corte (T1+T2) con el usuario.
- **L3 (19/12/2026, usuario):** "Dale, arrancá" → primer corte T1+T2 con conector simulado.
- **L4 (T1):** Puerto `AdvertisingConnector`, `metaConfigurationFromEnv` (banderas `META_READ_ENABLED`/`META_SPEND_POSTING_ENABLED`/`META_ALERTS_ENABLED`, `META_CONNECTOR=graph|simulado`, token por `META_ACCESS_TOKEN_SECRET_REF=env:NOMBRE`), `MetaGraphConnector` (token solo en cabecera, paginación sin salir del host, códigos 190/17/613/80004/100/200 mapeados), conector simulado y desactivado, `GET /integrations/meta/status`. RED observado en id y configuración; el conector se escribió antes de correr su test (sin RED observado). 32 tests verdes, typecheck limpio. Decisión: no se persiste `AdvertisingConnection`; la conexión es única y sale de la configuración, el estado se comprueba en vivo.
- **L5 (entorno):** Los tests de persistencia fallaban todos en Windows antes de este trabajo (`spawnSync npx ENOENT` en `test/support/postgres-test-database.ts`). Se corrige ejecutando el CLI de Prisma con `node`. Al cortar dos corridas de la suite quedaron sesiones `CREATE/DROP DATABASE` huérfanas que trabaron PostgreSQL; se reinicia el contenedor.
- **L6 (T2):** Migración `20261219000000_integracion_meta_catalogo_y_vinculos` (aditiva): `MetaAdAccount`, `AdAccountBinding`, `AdAccountBindingAudit`; índices únicos parciales (un vínculo abierto por cuenta y por pauta), trigger «la pauta es del cliente», auditoría de solo inserción. Política pura `decideBinding` (16 tests). Casos de uso: descubrir, importar por id, listar con sugerencias desde `Pauta.externalAccountId`, vincular en lote con resultado por fila. Endpoints ADMIN `POST discover`, `POST accounts/import`, `GET accounts`, `POST bindings/bulk`.
- **L7 (21/12/2026, verificación):** El usuario reinicia Docker; se borran las 80 bases `andlocal_test_*` huérfanas de L5. `test/meta-catalog-binding.persistence.spec.ts`: 16/17 en la primera corrida (la fila «pauta de otro cliente» repetía la pauta de otra fila y saltaba `DUPLICATE_IN_BATCH`; se corrige el dato del test, la regla queda) y 17/17 después. El helper de base suma `node_modules/.bin` al PATH, como hacía `npx`, para que el seed encuentre `tsx`. Preparar una base tarda ~14 s en esta máquina y 29 specs usan el límite de vitest por defecto (10 s): la suite con base se corre con `--hookTimeout=300000` contra un PostgreSQL descartable en memoria (`TEST_DATABASE_URL`). Migración aplicada en la base de desarrollo.
- **L8 (22/12/2026, cierre del corte T1+T2):** Suite con base: 360 tests en verde, sumando la corrida conjunta (359) y la de `multicuenta-fase-1` sola (su migración necesita más de 120 s si compite por CPU). Suite sin base: un solo fallo, `tesseract-ocr-processor.spec.ts` («letra diminuta»: lee 1000.09 y PRODUBANCO), que falla también solo y en código que esta rama no toca. Prueba en vivo con el conector simulado: sin sesión 401, cliente y gestor 403, admin 200; descubrir dos veces da 6 creadas y después 6 actualizadas. La base de desarrollo queda con esas 6 cuentas simuladas, sin vínculos. Siguiente paso: T3 (pantalla de administración), por confirmar.
- **L9 (22/12/2026, pedido):** «Dale, seguí», en respuesta a «¿Sigo con la pantalla de administración en una rama apilada sobre este PR?». El corte T1+T2 está en el PR 56 (`feat/meta-ads-integracion` hacia `master`); T3 va en `feat/meta-ads-admin`, apilada sobre esa rama.
- **L10 (T3):** `GET accounts` suma `bindablePautas` (pautas de Meta activas o suspendidas, sin vínculo abierto) para que la pantalla ofrezca solo lo que el backend acepta. La pauta se elige en la fila, una misma pauta no se ofrece dos veces, la sugerencia por id escrito por el cliente nunca se aplica sola y nada se guarda sin revisar los pares. La pantalla avisa que el vínculo no se puede deshacer desde ahí: el cierre llega con T5. Fuera de este corte: historial de sincronización, reintento por cuenta (T4) y activación financiera (T5).
- **L11 (T3, verificación):** Persistencia y unitarias del módulo 57/57; front 1196/1196; typecheck, lint y build sin errores. Vincular probado por HTTP con el conector simulado en una base descartable: 2 creados y, al repetir, 2 sin cambios. En el navegador, 1440 y 375 px; se corrigió un desborde del filtro en móvil. Responsive: los 50 casos de la pantalla (10 tamaños × 5 estados) pasan, en tandas por el límite de 10 ingresos por minuto. Nada se probó contra Meta real (no hay token). Evaluación de riesgo: medio, sin revisión pendiente (`under_budget`).
