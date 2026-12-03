import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { PrismaService } from "../../../database/prisma.service";
import { AvatarRepository } from "../application/ports/avatar.ports";

@Injectable()
export class PrismaAvatarRepository implements AvatarRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByUser(userId: string) {
    const avatar = await this.prisma.userAvatar.findUnique({ where: { userId }, select: { content: true } });
    return avatar ? Buffer.from(avatar.content) : null;
  }

  async save(userId: string, content: Buffer) {
    const data = { content: new Uint8Array(content), version: randomUUID() };
    await this.prisma.userAvatar.upsert({ where: { userId }, create: { userId, ...data }, update: data });
  }

  async remove(userId: string) {
    await this.prisma.userAvatar.deleteMany({ where: { userId } });
  }
}
