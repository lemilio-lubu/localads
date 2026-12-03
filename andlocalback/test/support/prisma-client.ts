import { PrismaClient } from "../../src/database/prisma-client";
import { postgresAdapter } from "../../src/database/postgres-adapter";

export const testPrismaClient = (url: string) => new PrismaClient({ adapter: postgresAdapter(url) });
