import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { ADVERTISING_CONNECTOR, AdvertisingConnector } from "./application/ports/advertising-connector";
import { META_CATALOG_REPOSITORY, MetaCatalogRepository } from "./application/ports/meta-catalog.repository";
import { BindMetaAccounts } from "./application/use-cases/bind-meta-accounts";
import { DiscoverMetaAccounts } from "./application/use-cases/discover-meta-accounts";
import { GetMetaIntegrationStatus } from "./application/use-cases/get-meta-integration-status";
import { ImportMetaAccounts } from "./application/use-cases/import-meta-accounts";
import { ListMetaAccounts } from "./application/use-cases/list-meta-accounts";
import { DisabledAdvertisingConnector } from "./infrastructure/meta/disabled.connector";
import { MetaConfiguration, metaConfigurationFromEnv } from "./infrastructure/meta/meta-config";
import { MetaGraphConnector } from "./infrastructure/meta/meta-graph.connector";
import { SimulatedMetaConnector } from "./infrastructure/meta/simulated-meta.connector";
import { PrismaMetaCatalogRepository } from "./infrastructure/persistence/prisma-meta-catalog.repository";
import { MetaIntegrationController } from "./presentation/meta-integration.controller";

export const META_CONFIGURATION = Symbol("META_CONFIGURATION");

/* Integración de solo lectura con Meta Ads (ARD-002). La configuración se
   valida al arrancar (ver meta-config.ts): si está incompleta, el backend no
   arranca en vez de fallar en la primera sincronización. */
@Module({
  imports: [AuthModule],
  controllers: [MetaIntegrationController],
  providers: [
    { provide: META_CONFIGURATION, useFactory: () => metaConfigurationFromEnv() },
    {
      provide: ADVERTISING_CONNECTOR,
      inject: [META_CONFIGURATION],
      useFactory: (config: MetaConfiguration): AdvertisingConnector => {
        if (config.connector === "graph" && config.graph) return new MetaGraphConnector(config.graph);
        if (config.connector === "simulado") return new SimulatedMetaConnector();
        return new DisabledAdvertisingConnector();
      },
    },
    PrismaMetaCatalogRepository,
    { provide: META_CATALOG_REPOSITORY, useExisting: PrismaMetaCatalogRepository },
    {
      provide: GetMetaIntegrationStatus,
      inject: [ADVERTISING_CONNECTOR, META_CONFIGURATION, META_CATALOG_REPOSITORY],
      useFactory: (connector: AdvertisingConnector, config: MetaConfiguration, catalog: MetaCatalogRepository) => new GetMetaIntegrationStatus(connector, config, undefined, catalog),
    },
    {
      provide: DiscoverMetaAccounts,
      inject: [ADVERTISING_CONNECTOR, META_CATALOG_REPOSITORY],
      useFactory: (connector: AdvertisingConnector, catalog: MetaCatalogRepository) => new DiscoverMetaAccounts(connector, catalog),
    },
    {
      provide: ImportMetaAccounts,
      inject: [ADVERTISING_CONNECTOR, META_CATALOG_REPOSITORY],
      useFactory: (connector: AdvertisingConnector, catalog: MetaCatalogRepository) => new ImportMetaAccounts(connector, catalog),
    },
    { provide: ListMetaAccounts, inject: [META_CATALOG_REPOSITORY], useFactory: (catalog: MetaCatalogRepository) => new ListMetaAccounts(catalog) },
    { provide: BindMetaAccounts, inject: [META_CATALOG_REPOSITORY], useFactory: (catalog: MetaCatalogRepository) => new BindMetaAccounts(catalog) },
  ],
})
export class AdvertisingIntegrationsModule {}
