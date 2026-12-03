import { Module } from "@nestjs/common";
import { AVATAR_IMAGE_PROCESSOR, AVATAR_REPOSITORY, AvatarImageProcessor, AvatarRepository } from "./application/ports/avatar.ports";
import { ChangeAvatar } from "./application/use-cases/change-avatar";
import { PrismaAvatarRepository } from "./infrastructure/prisma-avatar.repository";
import { SharpAvatarImageProcessor } from "./infrastructure/sharp-avatar-image.processor";
import { AvatarsController } from "./presentation/avatars.controller";

@Module({
  controllers: [AvatarsController],
  providers: [
    PrismaAvatarRepository,
    { provide: AVATAR_REPOSITORY, useExisting: PrismaAvatarRepository },
    { provide: AVATAR_IMAGE_PROCESSOR, useClass: SharpAvatarImageProcessor },
    { provide: ChangeAvatar, inject: [AVATAR_REPOSITORY, AVATAR_IMAGE_PROCESSOR], useFactory: (avatars: AvatarRepository, images: AvatarImageProcessor) => new ChangeAvatar(avatars, images) },
  ],
})
export class AvatarsModule {}
