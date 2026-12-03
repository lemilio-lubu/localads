import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "./prisma-client";
import { postgresAdapter } from "./postgres-adapter";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ adapter: postgresAdapter(process.env.DATABASE_URL ?? "") });
  }

  /* Una consulta de verdad: si la base no responde, la API no arranca y el
     despliegue anterior sigue en pie. */
  async onModuleInit() {
    await this.$connect();
    await this.$queryRaw`SELECT 1`;
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
