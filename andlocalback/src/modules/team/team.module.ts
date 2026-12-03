import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { AuditModule } from "../../common/audit/audit.module";
import { SECURITY_AUDIT_LOG, SecurityAuditLog } from "../../common/audit/security-audit.port";
import { CredentialsService } from "../auth/credentials.service";
import { TEAM_CREDENTIALS_ISSUER, TeamCredentialsIssuer } from "./application/ports/team-credentials.port";
import { TEAM_REPOSITORY, TeamRepository } from "./application/ports/team.repository";
import { ManageTeam } from "./application/use-cases/manage-team";
import { PrismaTeamRepository } from "./infrastructure/prisma-team.repository";
import { OwnProfileController } from "./presentation/own-profile.controller";
import { OWN_LOGIN, OwnLogin } from "./application/ports/own-login.port";
import { ManageOwnProfile } from "./application/use-cases/manage-own-profile";
import { PrismaOwnLogin } from "./infrastructure/prisma-own-login";
import { TeamController } from "./presentation/team.controller";

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [TeamController, OwnProfileController],
  providers: [
    PrismaTeamRepository,
    { provide: TEAM_REPOSITORY, useExisting: PrismaTeamRepository },
    { provide: TEAM_CREDENTIALS_ISSUER, useExisting: CredentialsService },
    { provide: OWN_LOGIN, useClass: PrismaOwnLogin },
    {
      provide: ManageOwnProfile,
      inject: [TEAM_REPOSITORY, OWN_LOGIN, SECURITY_AUDIT_LOG],
      useFactory: (team: TeamRepository, login: OwnLogin, audit: SecurityAuditLog) => new ManageOwnProfile(team, login, audit),
    },
    {
      provide: ManageTeam,
      inject: [TEAM_REPOSITORY, TEAM_CREDENTIALS_ISSUER, SECURITY_AUDIT_LOG],
      useFactory: (team: TeamRepository, credentials: TeamCredentialsIssuer, audit: SecurityAuditLog) => new ManageTeam(team, credentials, audit),
    },
  ],
})
export class TeamModule {}
