# ARD-002 | Integración de Meta Ads y control inteligente de presupuesto

**Producto:** Local ADS · **Versión:** 1.0 · **Fecha:** 19/12/2026  
**Estado:** propuesta lista para revisión técnica; reemplaza los supuestos de vinculación del ARD-001 para este alcance.

## 1. Contexto confirmado

Local ADS administra un Business Portfolio empresarial en Meta y cada cliente dispone de su propia cuenta publicitaria dentro de ese portafolio. El equipo de Local ADS opera las campañas. La plataforma interna ya contempla clientes, cuentas, pautas, recargas, comprobantes, verificaciones, pagos, transacciones, facturas y modalidades prepago/postpago.

El objetivo no es crear otra plataforma de anuncios ni usar Master Metrics. Es integrar nativamente el ecosistema existente con la Marketing API de Meta para automatizar el consumo, visualizar métricas por cliente y mejorar el control presupuestario.

### Decisión arquitectónica

- Una integración server-to-server, administrada por Local ADS, mediante una aplicación Meta y un System User autorizado.
- Los clientes NO conectan Facebook mediante OAuth, no proporcionan credenciales de Meta y no necesitan rol en la aplicación de Meta para ver su dashboard interno.
- Cada cuenta publicitaria Meta se vincula de forma explícita a una pauta financiera de su cliente en Local ADS. No se asignan campañas individualmente para contabilizar el gasto.
- La cuenta publicitaria es la fuente canónica de consumo. Las campañas se usan solo para análisis.
- Mantener monolito modular NestJS, Prisma/PostgreSQL y frontend Next.js. No rehacer la lógica existente de recargas y verificaciones.
- El sistema es de solo lectura con respecto a Meta. No modifica presupuestos, pausa anuncios ni realiza pagos en Meta.

**Restricción inicial propuesta:** una cuenta Meta tiene una pauta financiera activa a la vez. Un cliente puede tener varias pautas/cuentas externas. Si ya existen varias pautas internas que representan idéntica cuenta Meta, resolver su relación antes de iniciar débitos; agregar el mismo consumo a más de una billetera es incorrecto.

## 2. Objetivos y alcance

| Capacidad | Requisito |
|---|---|
| AD-01 Conectividad | Autorizar una única integración centralizada de Meta y verificar estado. |
| AD-02 Inventario | Descubrir/importar cuentas publicitarias autorizadas, moneda, zona horaria y estado. |
| AD-03 Vinculación | Vincular una cuenta Meta con cliente y pauta existente; admitir selección masiva y auditar cambios. |
| AD-04 Ingesta | Obtener consumo diario a nivel de cuenta y métricas iniciales por cuenta/campaña. |
| AD-05 Control presupuestario | Contabilizar gasto incremental sin duplicidad, manejar correcciones y corte inicial. |
| AD-06 Predicción | Calcular burn rate, días restantes y estado de riesgo por pauta. |
| AD-07 Notificaciones | Alertar automáticamente a clientes y responsables cuando autonomía <= 3 días. |
| AD-08 Analítica | Dashboard gerencial y dashboard filtrado por cliente; drill-down por campaña. |
| AD-09 Operación | Monitorear sincronización, errores, permisos, frescura y reconciliación. |

Fuera de alcance MVP: Google/TikTok, conexión autoservicio OAuth, escritura en Meta, machine learning avanzado, generación de campañas, cobro automático y garantizar continuidad de entrega frente a cualquier bloqueo de Meta.

## 3. Arquitectura C4 — contexto

```mermaid
flowchart LR
    Client[Cliente Local ADS] --> Platform[Local ADS]
    Admin[Administrador / operador] --> Platform
    Platform -->|Lee consumo y métricas| Meta[Meta Marketing API]
    Platform -->|Envía alertas| Notify[Proveedor WhatsApp / email]
    subgraph Portfolio[Business Portfolio de Local ADS]
      A[Cuenta publicitaria cliente A]
      B[Cuenta publicitaria cliente B]
      C[Cuenta publicitaria cliente C]
    end
    Meta --- Portfolio
```

## 4. Arquitectura C4 — contenedores y componentes

```mermaid
flowchart TB
  UI[Next.js: Admin y portal Cliente] -->|HTTPS / RBAC| API[NestJS: API]
  API --> Catalog[Advertising Integration / Binding]
  API --> Finance[Recargas, billeteras, pagos y transacciones existentes]
  API --> Analytics[Advertising Analytics]
  API --> Budget[Budget Intelligence]
  Catalog --> DB[(PostgreSQL / Prisma)]
  Finance --> DB
  Analytics --> DB
  Budget --> DB
  Scheduler[Scheduler] --> Queue[Cola persistente de jobs]
  Queue --> Worker[Meta Sync Worker]
  Worker --> Connector[MetaAdsConnector]
  Connector -->|Token| Secrets[Gestor de secretos]
  Connector -->|HTTPS| Meta[Meta Marketing API]
  Worker --> DB
  Worker --> Finance
  Finance --> Budget
  Budget --> Outbox[Outbox de alertas]
  Outbox --> Sender[Notification Worker]
  Sender --> Providers[WhatsApp / email]
```

El worker puede ejecutarse inicialmente junto a la API si existe un único scheduler persistente y control de concurrencia; separar como proceso/servicio al crecer. El frontend nunca recibe el token de Meta. PostgreSQL es el read model histórico; cada vista del cliente consulta nuestra API, no Meta. Si se dispone de Redis, BullMQ es una alternativa razonable de cola; si no, una cola persistente en PostgreSQL con locks y reintentos evita incorporar infraestructura no justificada.

## 5. Configuración inicial de Meta (una sola vez)

### 5.1 Responsable: administrador del Business Portfolio

1. Acceder a https://business.facebook.com/settings/ con rol autorizado.
2. Confirmar el Business Portfolio ID y el listado de cuentas publicitarias administradas. Obtener tres IDs de muestra (preferiblemente clientes distintos) y moneda.
3. Revisar si ya existe aplicación Meta propia con acceso a Marketing API. Reutilizarla solamente si su titularidad, finalidad y controles de seguridad lo permiten; en otro caso crear una sola app "Local ADS Integrations" desde https://developers.facebook.com/apps/.
4. Vincular la aplicación con el portafolio y configurar el caso de uso de medición de rendimiento vía Marketing API (nombre verificable en el panel).
5. En Usuarios del sistema, crear un usuario empleado dedicado al worker de lectura. Asignar la app y las cuentas publicitarias con la tarea ANALYZE (o permiso equivalente de lectura). Si alguna cuenta pertenece a otro portafolio, primero deberá autorizarse el acceso de socio.
6. Generar un System User Access Token para la app con ads_read. Seleccionar una vigencia permitida y guardar el secreto directamente en el backend. No compartirlo con clientes.
7. Validar la app/token en https://developers.facebook.com/tools/debug/accesstoken/ . Confirmar scopes, vigencia y acceso a cada cuenta con GET Insights.
8. Revisar App Review / Permissions and Features: para cuentas propias puede bastar acceso estándar según el caso; confirmar el nivel efectivo requerido para activos delegados o de terceros. Business Verification / Access Verification y aprobación de acceso avanzado se completan cuando aplique. Que el portafolio exista no acredita que la app o el token ya estén autorizados.
9. Seleccionar una versión soportada de Graph API y fijarla en configuración; planificar actualizaciones de versión.
10. Establecer procedimiento para asignar nuevas cuentas al System User, rotar tokens, retirar cuentas y recuperar sincronización.

### 5.2 Permisos

| Permiso | Aplicación |
|---|---|
| ads_read | Obligatorio para lectura de Insights. |
| ANALYZE | Tarea/asignación sobre cada cuenta publicitaria; no es un scope OAuth. |
| business_management | Condicional para descubrir portafolio/activos/asignaciones por API; usar credencial administrativa separada si es necesario, no otorgarlo al worker sin justificación. |
| ads_management | No requerido en el alcance de solo lectura. |
| Advanced Access / tier | Validar según titularidad de activos y requisitos de la app. No asumir aprobación implícita. |

### 5.3 Configuración backend

```dotenv
META_GRAPH_VERSION=<version-validada>
META_APP_ID=<id-app>
META_BUSINESS_ID=<id-portfolio>
META_SYSTEM_USER_ID=<id-usuario-sistema>
META_ACCESS_TOKEN_SECRET_REF=<referencia-segura>
META_SYNC_INTERVAL_MINUTES=30
META_BACKFILL_DAYS=30
META_FORECAST_LOOKBACK_DAYS=3
META_ALERT_THRESHOLD_DAYS=3
```

App Secret solo si el flujo real lo requiere; no incluir valores secretos en variables públicas de Next.js, logs, respuestas, documentación ni Git.

## 6. PoC de lectura y descubrimiento

**Paso A — inventario.** Utilizar los activos asignados al System User, que pueden consultarse con fields=assigned_ad_accounts en el nodo del usuario del sistema y una credencial administrativa autorizada. Según la versión y accesos, validar los endpoints de inventario de activos propios/compartidos en el portafolio. El MVP admite importación por IDs o CSV provenientes del inventario de Meta: cada cuenta debe verificarse con el token operativo. Paginar todas las respuestas; no depender de que la primera página contenga todas las cuentas.

**Paso B — metadatos.** Probar en terminal segura (EDGE IDs canónicos en formato act_123; token solo en memoria/configuración segura):

```bash
curl -sS -G "https://graph.facebook.com/${META_GRAPH_VERSION}/${META_AD_ACCOUNT_ID}" \
  -H "Authorization: Bearer ${META_ACCESS_TOKEN}" \
  --data-urlencode 'fields=id,account_id,name,currency,timezone_name,account_status'
```

**Paso C — consumo a nivel cuenta.**

```bash
curl -sS -G "https://graph.facebook.com/${META_GRAPH_VERSION}/${META_AD_ACCOUNT_ID}/insights" \
  -H "Authorization: Bearer ${META_ACCESS_TOKEN}" \
  --data-urlencode 'level=account' \
  --data-urlencode 'fields=account_id,date_start,date_stop,spend,impressions,clicks,reach,ctr,cpc,cpm,actions' \
  --data-urlencode 'time_increment=1' \
  --data-urlencode 'time_range={"since":"2026-12-16","until":"2026-12-18"}'
```

**Paso D — métricas de campaña.** Repetir con level=campaign y fields que incluyan campaign_id,campaign_name. No usar esos datos para volver a cargar el consumo de la cuenta: es el mismo gasto visto a otro nivel. Los resultados de alcance y algunas conversiones no son agregables directamente.

**Criterio PoC:** tres cuentas de clientes diferentes, identificadores/moneda correctos, gasto por fecha contrastado con Ads Manager utilizando el mismo período y zona horaria, y rechazo de una cuenta no asignada. No hacer débitos durante la PoC.

## 7. Flujo de negocio: vinculación de la cuenta al cliente

### 7.1 Ejemplo de relación

| Local ADS Cliente | Pauta existente | Cuenta externa Meta | Fuente de gasto |
|---|---|---|---|
| Cliente A | Pauta Meta 01 | act_111 | Cuenta act_111 completa |
| Cliente B | Pauta Meta 02 | act_222 | Cuenta act_222 completa |
| Cliente C | Pauta Meta 03 | act_333 | Cuenta act_333 completa |

Los IDs son ficticios. La cuenta externa no reemplaza Cliente, Cuenta ni Pauta del dominio existente. Es una entidad de integración que conserva el identificador del proveedor.

### 7.2 Administración

1. Abrir Integraciones > Meta Ads. Mostrar conexión, última sincronización, cuentas descubiertas, vinculadas, no asignadas y error.
2. Ejecutar descubrimiento o importar IDs, con upsert y validación de acceso.
3. Seleccionar cuenta externa y elegir cliente/pauta existente; en lote, cada fila tiene su propia asignación.
4. Backend verifica RBAC, propiedad de la pauta, moneda, IDs no duplicados, vigencia de vinculación e incompatibilidades. Nunca inferir cliente por nombre de cuenta.
5. Guardar vínculo en estado ANALYTICS_ONLY, iniciar backfill y permitir visualización de datos.
6. Operador financiero reconcilia saldo inicial, gasto ya registrado y fecha/hora de corte. Aprobar activación financiera explícitamente.
7. Pasar a BILLING_ACTIVE. A partir del corte, se aplican los deltas de consumo a la pauta.
8. Para reasignar cuenta: desactivar vínculo existente, reconciliar último día de consumo, fijar corte, crear vínculo nuevo; histórico permanece asociado al vínculo original. Por simplicidad, preferir corte al inicio del día local de la cuenta. Restricción MVP: bloquear edición retroactiva sin procedimiento de ajuste autorizado.
9. Nuevas cuentas del portafolio se importan como NO_ASIGNADA; nunca descontar de billetera hasta asociación y activación confirmadas.

```mermaid
sequenceDiagram
    actor A as Administrador Local ADS
    participant API as NestJS
    participant M as Meta API
    participant DB as PostgreSQL
    participant W as Worker
    A->>API: Descubrir cuentas
    API->>M: Inventario autorizado
    M-->>API: Cuentas y metadatos
    API->>DB: Upsert catálogo
    A->>API: Vincular act_111 con pauta A
    API->>DB: Validar y crear vínculo ANALYTICS_ONLY
    API->>W: Encolar backfill
    W->>M: Insights por cuenta y día
    W->>DB: Histórico sin débitos retroactivos
    A->>API: Aprobar línea base y corte financiero
    API->>DB: Activar vínculo BILLING_ACTIVE
```

## 8. Modelo de datos — integración al esquema existente

No crear una segunda entidad Cliente ni billetera. Los nombres exactos de tablas/servicios se adaptarán tras revisar el repositorio. Relaciones propuestas:

```mermaid
erDiagram
    CLIENTE ||--o{ PAUTA : tiene
    ADVERTISING_CONNECTION ||--o{ META_AD_ACCOUNT : autoriza
    META_AD_ACCOUNT ||--o{ AD_ACCOUNT_BINDING : historial
    PAUTA ||--o{ AD_ACCOUNT_BINDING : vincula
    META_AD_ACCOUNT ||--o{ AD_ACCOUNT_DAILY_METRIC : reporta
    META_AD_ACCOUNT ||--o{ CAMPAIGN_DAILY_METRIC : reporta
    AD_ACCOUNT_BINDING ||--o{ SPEND_POSTING : contabiliza
    PAUTA ||--o{ TRANSACTION : registra
    SPEND_POSTING }o--|| TRANSACTION : referencia
    PAUTA ||--o{ BUDGET_PREDICTION : proyecta
    PAUTA ||--o{ ALERT_OUTBOX : notifica
```

| Nueva entidad | Campos y restricciones |
|---|---|
| AdvertisingConnection | id, provider, businessId, secretRef, status, scopes, lastValidatedAt, expiresAt |
| MetaAdAccount | id, connectionId, externalAccountId UNIQUE, name, currency, timezone, platformStatus, syncStatus, lastSuccessAt |
| AdAccountBinding | id, accountId, clientId, pautaId, effectiveFrom, effectiveTo, billingCutoverAt, initialSpendBaseline, status, createdBy, approvedBy |
| AdAccountDailyMetric | accountId, localDate, spend Decimal, currency, impressions BigInt, clicks BigInt, reach, actions JSON, fetchedAt; UNIQUE(accountId,localDate) |
| CampaignDailyMetric | accountId, externalCampaignId, localDate, spend, impressions, clicks, actions, fetchedAt; UNIQUE(accountId,externalCampaignId,localDate) |
| SpendPosting | bindingId, localDate, previousRecognizedSpend, newRecognizedSpend, delta, revision, transactionId; UNIQUE(bindingId,localDate,revision) |
| BudgetPrediction | pautaId, computedAt, balance, burnRate, daysRemaining nullable, risk, freshness, modelVersion |
| SyncRun | accountId, status, dateRange, startedAt, finishedAt, errorCode, attempt |
| AlertOutbox | pautaId, alertType, episodeId, severity, channel, status, attempts, providerMessageId, sentAt |

Restricciones PostgreSQL: índice único parcial para una asociación financiera/no cerrada por cuenta y una cuenta por pauta en MVP; FKs según modelo actual; Decimal monetario con redondeo de acuerdo a la moneda y precisión de contabilidad existente. Los identificadores externos se guardan como string, no number JS.

## 9. Diseño de módulos NestJS

```text
src/modules/
  advertising-integrations/
    meta/
      meta-ads.connector.ts
      meta-auth.service.ts
      meta-discovery.service.ts
      meta.types.ts
      meta.mapper.ts
    account-binding.service.ts
    sync/
      advertising-sync.scheduler.ts
      advertising-sync.worker.ts
      metric-repository.ts
    advertising-integrations.controller.ts
  advertising-analytics/
  budget-intelligence/
    spend-reconciliation.service.ts
    burn-rate.service.ts
    budget-prediction.service.ts
    budget-risk.service.ts
  notifications/
  [módulos existentes de clientes, pautas, recargas y transacciones]
```

Contrato común del adaptador (pseudocódigo):

```typescript
interface AdvertisingConnector {
  getAccount(externalId: string): Promise<ExternalAdAccount>;
  getAccountDailyMetrics(id: string, range: DateRange): Promise<AccountDailyMetric[]>;
  getCampaignDailyMetrics(id: string, range: DateRange): Promise<CampaignDailyMetric[]>;
}
```

Separar token/descubrimiento del adaptador lector. Metadatos de cuenta y métricas crudas se validan y normalizan antes de persistir. Mantener adapters para futuros proveedores sin implementarlos ahora.

### Contratos HTTP internos propuestos

| Método | Endpoint | Rol |
|---|---|---|
| GET | /integrations/meta/status | Admin |
| POST | /integrations/meta/discover | Admin |
| GET | /integrations/meta/accounts | Admin |
| POST | /integrations/meta/bindings/bulk | Admin |
| POST | /integrations/meta/bindings/:id/activate-billing | Admin financiero |
| POST | /integrations/meta/accounts/:id/sync | Admin |
| POST | /integrations/meta/bindings/:id/close | Admin financiero |
| GET | /pautas/:id/advertising-metrics?from=&to=&level=account | Cliente propietario o admin |
| GET | /pautas/:id/budget-status | Cliente propietario o admin |
| GET | /admin/budget-overview | Admin |

Ejemplo de vinculación masiva:
```json
{"bindings":[{"externalMetaAccountId":"act_111","clientId":"cli_a","pautaId":"pauta_a"},{"externalMetaAccountId":"act_222","clientId":"cli_b","pautaId":"pauta_b"}]}
```
Responder resultados por fila (éxito/conflicto/error); declarar si el lote admite éxitos parciales. Operación idempotente: repetir el mismo vínculo devuelve su estado sin duplicarlo.

## 10. Motor de sincronización

### Cadencia propuesta (ajustar con PoC)

| Trabajo | Frecuencia inicial |
|---|---|
| Catálogo de cuentas | Manual + diario |
| Spend a nivel cuenta | 30 minutos |
| Campañas / rendimiento | 2 horas |
| Reconciliación de datos recientes | Cada sincronización: ventana móvil de 3 días; diaria: 7 días o más según ajustes observados |
| Revisión de conexión y errores | Cada ejecución |
| Predicción | Después de gasto, recarga aplicada, modificación de crédito o reconciliación |

Backfill analítico inicial 30 días; no debita histórico. Usar límites y paginación, jitter, backoff y concurrencia controlada. API puede retrasar o modificar valores: etiquetar datos con fecha de última lectura y zona horaria de cuenta; no prometer gasto en tiempo real. No interpretar error o respuesta incompleta como 0. Distinguir ausencia de actividad corroborada frente a dato faltante. Jobs aislados por cuenta; fallo de A no impide sincronizar B. Impedir ejecución concurrente sobre una misma cuenta/fecha y utilizar bloqueo transaccional para movimientos.

## 11. Integración con billetera y transacciones existentes

El gasto de Meta es consumo publicitario, no saldo bancario, factura final ni saldo de la cuenta de Meta.

**Prepago:** saldo de pauta = saldo inicial + recargas efectivamente aprobadas/aplicadas - consumo contabilizado +/- ajustes explícitos. Una recarga pendiente de verificación no financia el saldo. No mezclar impuestos, comisiones o cargos externos con spend sin regla contable aprobada.

**Postpago:** crédito disponible = límite operativo de crédito autorizado - consumo/deuda vigente conforme a las reglas de negocio actuales. Un pago verificado reduce la obligación según la política actual. No simular saldo efectivo usando el límite, ni deducir una misma deuda dos veces. Si no existe límite de crédito explícito, marcar sin proyección de autonomía y no inventar un saldo.

**Saldo global del cliente:** únicamente visual, calculado desde pautas compatibles; no debitarlo directamente. No sumar monedas diferentes sin política aprobada.

### Reconocimiento idempotente

Meta entrega valores acumulados por día. Para cada vínculo y fecha, mantener el consumo ya reconocido en nuestro libro de transacciones:

    delta = gasto_canónico_actual - consumo_ya_reconocido

Si la ventana de activación comienza intradía, restar el gasto previo registrado en la línea base del corte. Preferir inicio de día local. Mantener revisiones por fecha; una corrección hacia abajo produce ajuste firmado (no borrar el registro original). Si el gasto cambia después de cerrar un vínculo, corregir el período del vínculo históricamente correspondiente, no cargar al nuevo cliente. Para períodos cerrados, aplicar procedimiento de ajuste supervisado.

Completar dentro de una transacción de base de datos: lock, validar vínculo activo/fecha, upsert canónico, calcular delta, registrar movimiento por clave de idempotencia, actualizar balance conforme al motor financiero existente, publicar evento/outbox y commit. Si delta = 0 no crear movimiento. Correcciones, reintentos y reinicios no deben duplicar efecto.

Ejemplo en USD, suponiendo inicio con 100 y gasto del día previamente reconocido 0:

| Lectura | Spend acumulado | Delta aplicado | Saldo |
|---|---:|---:|---:|
| 10:00 | 20 | 20 | 80 |
| 10:30 | 25 | 5 | 75 |
| 11:00 | 25 | 0 | 75 |
| 11:30 | 24 | -1 | 76 |

El saldo operativo puede caer por debajo de cero por retraso de datos; no ocultar déficit truncándolo en la contabilidad. Mostrar riesgo agotado y saldo/deuda real según modalidad. No pausar campañas automáticamente. Future capability: reconciliar límite o saldo de facturación Meta cuando exista fuente autorizada y semántica compatible.

## 12. Motor predictivo anti-apagón

MVP determinista, versionado y explicable. Usar los tres días completos más recientes en zona horaria de la cuenta.

    burnRate = (spend D-1 + spend D-2 + spend D-3) / 3
    daysRemaining = saldoOperativo / burnRate

Saldo operativo = billetera disponible para prepago, crédito disponible para postpago.

| Estado | Regla |
|---|---|
| EXHAUSTED | saldo operativo <= 0 |
| CRITICAL | 0 < autonomía <= 1 día |
| WARNING | 1 < autonomía <= 3 días |
| HEALTHY | autonomía > 3 días |
| NO_SPEND | burn rate = 0 y los tres días están completos/confirmados |
| INSUFFICIENT_DATA | no hay tres días completos o saldo/límite confiable |
| STALE | última sincronización supera umbral operativo configurable |

Estado del pronóstico y frescura se guardan por separado internamente, para que un saldo conocido agotado no se oculte por una lectura vieja. Estados parciales no disparan una alerta de agotamiento basada en una predicción falsa; sí pueden generar alerta operativa de datos desactualizados. Si el gasto es cero, no inventar días infinitos como valor numérico. Guardar cálculo, datos fuente y versión.

Ejemplo: saldo 90 USD, gasto 25/30/35 USD, burn rate 30, autonomía 3 días. Se crea aviso WARNING. Tras una recarga aprobada de 100, el saldo pasa a 190 y autonomía estimada 6.33 días; se cierra el episodio. No garantizar que Meta siga entregando anuncios: restricciones, bloqueo de pagos o problemas de cuenta pueden producir apagones incluso con presupuesto interno disponible.

Evolución posterior: contrastar promedio de tres días contra promedio ponderado/estacional mediante backtesting temporal; medir error de pronóstico, anticipación y falsas alertas antes de introducir ML. No se requiere LLM para el MVP.

## 13. Notificaciones

Evento interno budget.risk.changed, emitido tras commit. Crear outbox transaccional con pauta, episodio de riesgo, severidad y canal. Idempotencia por (pauta, episodio, severidad, canal). Notificar al entrar en WARNING/CRITICAL/EXHAUSTED o escalación; no cada 30 minutos. Cerrar episodio al restablecer salud. Si falla WhatsApp, reintentar con backoff; el éxito registrado en un canal no reenvía ese mismo canal. Controlar destinos, consentimiento, plantillas aprobadas si aplican y estado de entrega.

Mensaje ilustrativo: "Tu pauta Meta dispone de USD 90. Su consumo promedio diario es USD 30. Estimamos 3 días de saldo. Puedes revisar tu pauta y gestionar una recarga en Local ADS."

## 14. Frontend: integración dentro del portal existente

### Admin — Integraciones > Meta Ads
- Estado conexión global y última lectura exitosa, sin mostrar token.
- Descubrir/importar cuentas; vista de nombre, ID, moneda, estado Meta, cliente, pauta y última sincronización.
- Vincular varias filas, validar conflictos, modo solo analítica/activación financiera y error de conexión.
- Historial de ejecuciones, reintento por cuenta y reconciliación.

### Admin — Control inteligente de presupuesto
- Tabla por cliente/pauta con saldo o crédito disponible, consumo del período, consumo diario estimado, autonomía, riesgo y frescura.
- Filtros por cliente, riesgo, pauta, conexión y moneda.
- Acciones: ver detalle, solicitar recarga por flujo actual, inspeccionar transacciones y alertas.

### Cliente — Detalle de su pauta
- Tarjetas de saldo/consumo/burn rate/días restantes.
- Gráfico de gasto diario y proyección de saldo sin nuevas recargas.
- Métricas seleccionables por fechas: impresiones, clics, CTR, CPC, CPM, conversiones según definición, CPA, ROAS si existe valor atribuido comparable.
- Tabla por campaña dentro de su cuenta y estado de actualización.
- Acción Recargar usa el módulo actual; no crea un segundo proceso de pago.
- En todo endpoint, filtrar por vínculo autorizado y cliente autenticado. No exponer catálogo central al portal cliente.

No sumar alcance diario como alcance del período. Calcular CTR/CPC/CPM desde totales compatibles; conversiones y ROAS requieren definición de acción, ventana de atribución y moneda. Etiquetar métricas ausentes como no disponibles, no cero.

## 15. Seguridad, observabilidad y requisitos no funcionales

- Token únicamente en backend, rotación, revocación, scopes mínimos y acceso a activos concretos; nunca en Git, URL registrada ni respuesta al cliente.
- TLS y RBAC server-side. Validar que pauta pertenezca al cliente para cada lectura y mutación. Manejar roles reales ya implementados.
- Audit trail en vinculaciones, activación financiera, corte, ajustes, desconexión, eventos y notificaciones.
- Estado de datos visible (lastSuccessAt, lastAttemptAt, error y freshness). No presentar dato obsoleto como vigente.
- Alertar al equipo si fallan credenciales, aumenta latencia, se supera cuota, aparecen diferencias de reconciliación o saldo no confiable.
- Medir cuentas activas, jobs en cola, duración, errores por cuenta, tasa de reintentos, retraso de datos y diferencias contables.
- Definir retención de métricas y proceso de eliminación/revocación acorde con obligaciones de datos y Meta; no almacenar PII de leads para este alcance.

## 16. Migración y rollout sin afectar producción

1. Revisar el esquema Prisma y servicios existentes (saldos, transacciones, crédito, permisos, recargas, notificaciones). Mapear nombres reales, signos, estados y métodos antes de modificar.
2. Crear migraciones aditivas; no alterar balances históricos. Feature flags independientes: META_READ_ENABLED, META_SPEND_POSTING_ENABLED, META_ALERTS_ENABLED.
3. Conectar en staging con 3 cuentas autorizadas; validar inventario e Insights.
4. Habilitar analytics-only en producción controlada. Comparar spend con Ads Manager y operación manual.
5. Para cada pauta, acordar moneda, saldo inicial, gasto ya reconocido, momento de corte y política de ajustes. Confirmar por operador. Si falta alguna condición, mantener analytics-only.
6. Activar contabilización para un cliente piloto. Comparar transacciones y saldo con registros operativos; después extender por lotes.
7. Habilitar predicciones visuales y luego mensajes automáticos con consentimiento y deduplicación verificados.
8. Si falla, desactivar débitos/alertas mediante flags; no borrar métricas, vínculos ni movimientos. Reconciliar faltantes y duplicidades antes de reactivar.

## 17. Criterios de aceptación y pruebas

| ID | Escenario | Resultado esperado |
|---|---|---|
| AC-01 | 3 cuentas autorizadas | Cada cuenta devuelve gasto y metadatos correctos sin OAuth del cliente |
| AC-02 | Nuevo activo no asignado al worker | Se muestra pendiente o no accesible; no se sincroniza ni debita |
| AC-03 | Vincular cuenta A a pauta B incorrecta | Rechazo por conflictos/RBAC o revisión administrativa antes de activación |
| AC-04 | Misma cuenta a dos pautas activas | Rechazo e integridad preservada |
| AC-05 | Dos lecturas iguales/reintentos concurrentes | Un efecto financiero máximo por revisión |
| AC-06 | Spend corregido 25 a 24 | Ajuste de -1 auditable y saldo aumenta 1 |
| AC-07 | Backfill anterior al corte | Histórico disponible, saldo inalterado |
| AC-08 | Fecha de corte intradía | Solo consumo posterior a baseline entra al ledger |
| AC-09 | Cliente A consulta identificador de B | Acceso denegado; no fuga de métricas o saldo |
| AC-10 | Saldo 90 y gastos 25,30,35 | Burn 30; autonomía 3; WARNING |
| AC-11 | Gasto faltante/error y cero real | Distinguir ausencia/obsolescencia de consumo cero |
| AC-12 | Recarga aprobada supera umbral | Recalcular; cerrar episodio y no repetir advertencia anterior |
| AC-13 | Crédito de postpago sin límite | Sin pronóstico; no fabricar saldo |
| AC-14 | Moneda distinta | Bloquear activación financiera hasta definir conversión o moneda compatible |
| AC-15 | Insights de campaña cargados | No crear un segundo débito |
| AC-16 | Corrección tras reasignación | Ajuste atribuido al vínculo histórico; nunca al nuevo cliente |
| AC-17 | Revocación de token/429 | Marcar error, reintentar según proceda y conservar dato previo con timestamp |
| AC-18 | Notificación falla y se reintenta | No repetir notificación ya entregada en otro canal |

Pruebas unitarias: normalización de Decimal, burn rate, transiciones y deltas. Integración: API Meta simulada paginada, cola, Prisma y transacciones. E2E: vinculación, sync, activación financiera, dashboard y recarga. Smoke tests con Meta real restringidos a lectura.

## 18. Backlog de implementación

| Épica | Historias técnicas |
|---|---|
| E1 Integración Meta | Configuración y secretos; adaptador, health-check, PoC y catálogo |
| E2 Vinculación | Modelo de binding, APIs y pantalla administrativa, importación/validación masiva |
| E3 Ingesta | Jobs persistentes, métricas diarias, backfill, paginación, logs y reintentos |
| E4 Presupuesto | Integrar ledger existente, corte, deltas, conciliación y crédito; rollout con flags |
| E5 Predicción | Burn rate, estado, recálculo por eventos y alertas outbox |
| E6 Analítica | API segura, dashboard cliente/admin y drill-down |
| E7 QA y producción | Pruebas de aislamiento, auditoría, conciliación, monitoreo y piloto |

Orden de entrega: E1 → E2 → E3 → E4; E6 puede iniciar después de E3; E5 depende de E4; E7 acompaña todo el proceso. No se estima esfuerzo definitivo hasta revisar código y disponibilidad de permisos.

## 19. Referencias oficiales y limitaciones

- Ads Insights API: https://developers.facebook.com/docs/marketing-api/insights/
- System Users: https://developers.facebook.com/docs/business-management-apis/system-users/
- Permisos y activos: https://developers.facebook.com/docs/business-management-apis/system-users/guides/permissions/
- Ad Account: https://developers.facebook.com/docs/graph-api/reference/adaccount/
- Límites de Insights: https://developers.facebook.com/docs/marketing-api/insights/best-practices/
- App Review: https://developers.facebook.com/docs/resp-plat-initiatives/app-review/introduction/
- Meta Marketing API en Postman (oficial): https://www.postman.com/meta/facebook-marketing-api/collection/0zr4mes/facebook-marketing-api-mapi

Confirmado por el usuario: un Business Portfolio centralizado y una cuenta publicitaria distinta por cliente. No se ha inspeccionado el repositorio real, accedido al portafolio ni realizado llamadas autenticadas. Son propuestas sujetas a validación: relación 1:1 cuenta/pauta activa, frecuencia 30 minutos, backfill 30 días, nombres de endpoints/tablas, umbral crítico de 1 día y ventanas de reconciliación. Deben verificarse la titularidad/accesos de las cuentas, requisitos de Meta, el libro de transacciones y la política de crédito antes de habilitar débitos automáticos.
