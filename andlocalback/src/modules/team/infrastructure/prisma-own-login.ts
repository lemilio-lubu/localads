import { Injectable } from "@nestjs/common";
import { appendBusinessEvents } from "../../../common/events/outbox";
import { PrismaService } from "../../../database/prisma.service";
import { PasswordService } from "../../auth/password.service";
import { OwnLogin } from "../application/ports/own-login.port";
import { usernameConflict } from "./prisma-team.repository";

@Injectable()
export class PrismaOwnLogin implements OwnLogin {
  constructor(private readonly prisma: PrismaService, private readonly passwords: PasswordService) {}

  async passwordMatches(userId: string, password: string) {
    const user = await this.prisma.authUser.findUnique({ where: { id: userId }, select: { passwordHash: true } });
    return user !== null && this.passwords.verify(password, user.passwordHash);
  }

  async changeEmail(userId: string, email: string) {
    try {
      await this.prisma.$transaction(async (database) => {
        await database.authUser.update({ where: { id: userId }, data: { username: email } });
        await appendBusinessEvents(database, { type: "security.login_email_changed", userId });
      });
    } catch (error) {
      throw usernameConflict(error);
    }
  }
}
