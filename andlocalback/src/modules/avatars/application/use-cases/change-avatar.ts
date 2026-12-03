import { assertAvatarUpload } from "../../domain/avatar-upload";
import { AvatarImageProcessor, AvatarRepository } from "../ports/avatar.ports";

export class ChangeAvatar {
  constructor(private readonly avatars: AvatarRepository, private readonly images: AvatarImageProcessor) {}

  async execute(command: Readonly<{ userId: string; image: Buffer }>): Promise<void> {
    assertAvatarUpload(command.image);
    await this.avatars.save(command.userId, await this.images.process(command.image));
  }
}
