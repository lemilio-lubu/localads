import { Prisma } from "./prisma-client";

type Constraint = Readonly<{ fields?: readonly string[]; index?: string }>;

/* Qué dato repetido rechazó la base: los campos o el índice del UNIQUE
   («Client_ruc_key»), según lo que informe el driver. null si no es eso. */
export function uniqueViolation(error: unknown): string | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") return null;
  const driver = error.meta?.driverAdapterError as { cause?: { constraint?: Constraint } } | undefined;
  const constraint = driver?.cause?.constraint;
  return constraint?.fields?.join(",") ?? constraint?.index ?? "";
}
