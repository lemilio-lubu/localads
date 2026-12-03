import { PrismaClient } from "../src/database/prisma-client";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { PrismaService } from "../src/database/prisma.service";
import { AvatarRepository } from "../src/modules/avatars/application/ports/avatar.ports";
import { ChangeAvatar } from "../src/modules/avatars/application/use-cases/change-avatar";
import { PrismaAvatarRepository } from "../src/modules/avatars/infrastructure/prisma-avatar.repository";
import { SharpAvatarImageProcessor } from "../src/modules/avatars/infrastructure/sharp-avatar-image.processor";
import { createTestDatabase } from "./support/postgres-test-database";
import { testPrismaClient } from "./support/prisma-client";

const solid = (alpha = 1) => sharp({ create: { width: 600, height: 300, channels: 4, background: { r: 10, g: 90, b: 20, alpha } } });

describe("cambiar el avatar", () => {
  const images = new SharpAvatarImageProcessor();
  const setup = () => {
    const save = vi.fn<AvatarRepository["save"]>().mockResolvedValue(undefined);
    return { save, change: new ChangeAvatar({ save } as unknown as AvatarRepository, images) };
  };

  it("guarda la foto cuadrada, pequeña y sin datos ocultos", async () => {
    const { save, change } = setup();
    const photo = await solid().jpeg().withExif({ IFD0: { Copyright: "dato oculto" } }).toBuffer();
    await change.execute({ userId: "user-1", image: photo });
    const [userId, content] = save.mock.calls[0];
    expect(userId).toBe("user-1");
    const metadata = await sharp(content).metadata();
    expect(metadata).toMatchObject({ format: "webp", width: 256, height: 256 });
    expect(metadata.exif).toBeUndefined();
    expect(content.length).toBeLessThan(20_000);
  });

  it("un logo con fondo transparente entra entero en el círculo", async () => {
    const logo = await sharp({ create: { width: 800, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: await sharp({ create: { width: 760, height: 360, channels: 4, background: "#0b5901" } }).png().toBuffer() }]).png().toBuffer();
    const result = await images.process(logo);
    const { data, info } = await sharp(result).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const alphaAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
    expect(info.width).toBe(256);
    expect(alphaAt(5, 5)).toBe(0);
    expect(alphaAt(128, 128)).toBe(255);
  });

  it("rechaza lo que no es una imagen permitida, lo vacío, lo grande y lo dañado", async () => {
    const { save, change } = setup();
    const run = (image: Buffer) => change.execute({ userId: "user-1", image });
    await expect(run(Buffer.alloc(0))).rejects.toMatchObject({ code: "AVATAR_REQUIRED" });
    await expect(run(Buffer.alloc(2 * 1024 * 1024 + 1, 0xff))).rejects.toMatchObject({ code: "AVATAR_TOO_LARGE" });
    await expect(run(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"))).rejects.toMatchObject({ code: "AVATAR_INVALID" });
    await expect(run(Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]))).rejects.toMatchObject({ code: "AVATAR_INVALID" });
    expect(save).not.toHaveBeenCalled();
  });
});

describe("PrismaAvatarRepository", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let repository: PrismaAvatarRepository;

  beforeAll(async () => {
    testDatabase = await createTestDatabase("avatars");
    prisma = testPrismaClient(testDatabase.url);
    repository = new PrismaAvatarRepository(prisma as PrismaService);
    for (const id of ["c1", "c2"]) {
      await prisma.authUser.create({ data: { id: `user-${id}`, username: `${id}@example.test`, passwordHash: "x", role: "ADMIN" } });
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  it("guarda, reemplaza y quita solo la del usuario", async () => {
    await repository.save("user-c1", Buffer.from("uno"));
    await repository.save("user-c2", Buffer.from("dos"));
    const before = (await prisma.userAvatar.findUniqueOrThrow({ where: { userId: "user-c1" } })).version;
    await repository.save("user-c1", Buffer.from("otra"));
    expect((await repository.findByUser("user-c1"))?.toString()).toBe("otra");
    expect((await prisma.userAvatar.findUniqueOrThrow({ where: { userId: "user-c1" } })).version).not.toBe(before);
    await repository.remove("user-c1");
    await repository.remove("user-c1");
    expect(await repository.findByUser("user-c1")).toBeNull();
    expect((await repository.findByUser("user-c2"))?.toString()).toBe("dos");
  });
});
