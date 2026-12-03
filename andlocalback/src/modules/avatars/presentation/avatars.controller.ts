import { Controller, Delete, Get, HttpCode, Inject, Put, Res, UploadedFile, UseFilters, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { Response } from "express";
import { CurrentUser, Roles } from "../../auth/auth.decorators";
import { AuthPrincipal } from "../../auth/auth.types";
import { ApplicationErrorFilter } from "../../recharges/presentation/application-error.filter";
import { AVATAR_REPOSITORY, AvatarRepository } from "../application/ports/avatar.ports";
import { ChangeAvatar } from "../application/use-cases/change-avatar";
import { MAX_AVATAR_BYTES } from "../domain/avatar-upload";

/* Un byte de más para que el límite lo diga el caso de uso, con su mensaje. */
const avatarUpload = { limits: { fileSize: MAX_AVATAR_BYTES + 1, files: 1 } };
const changeLimit = { default: { ttl: 60_000, limit: 10 } };

function sendImage(response: Response, content: Buffer) {
  response.type("image/webp").set({ "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store, max-age=0" }).send(content);
}

@Controller()
@UseFilters(ApplicationErrorFilter)
export class AvatarsController {
  constructor(
    private readonly changeAvatar: ChangeAvatar,
    @Inject(AVATAR_REPOSITORY) private readonly avatars: AvatarRepository,
  ) {}

  /* Siempre el propio: el usuario sale del token. Sin imagen, 204. */
  @Get("me/avatar")
  @Roles("CLIENT", "GESTOR", "ADMIN")
  async mine(@CurrentUser() user: AuthPrincipal, @Res() response: Response) {
    const content = await this.avatars.findByUser(user.userId);
    if (!content) { response.status(204).send(); return; }
    sendImage(response, content);
  }

  @Put("me/avatar")
  @Roles("CLIENT", "GESTOR", "ADMIN")
  @Throttle(changeLimit)
  @HttpCode(204)
  @UseInterceptors(FileInterceptor("avatar", avatarUpload))
  async change(@CurrentUser() user: AuthPrincipal, @UploadedFile() file?: Express.Multer.File) {
    await this.changeAvatar.execute({ userId: user.userId, image: file?.buffer ?? Buffer.alloc(0) });
  }

  @Delete("me/avatar")
  @Roles("CLIENT", "GESTOR", "ADMIN")
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthPrincipal) {
    await this.avatars.remove(user.userId);
  }
}
