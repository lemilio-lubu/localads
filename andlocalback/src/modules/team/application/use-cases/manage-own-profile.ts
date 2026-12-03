import { SecurityAuditLog } from "../../../../common/audit/security-audit.port";
import { ApplicationError } from "../../../../common/errors/application.error";
import { normalizeName, normalizeUsername, validateTeamEmail, validateTeamName } from "../../domain/team-member";
import { OwnLogin } from "../ports/own-login.port";
import { TeamRepository } from "../ports/team.repository";

/** Lo que una persona del equipo cambia de sí misma desde «mi cuenta». */
export class ManageOwnProfile {
  constructor(
    private readonly team: Pick<TeamRepository, "findById" | "update">,
    private readonly login: OwnLogin,
    private readonly audit: SecurityAuditLog,
  ) {}

  async rename(userId: string, rawName: string): Promise<{ name: string }> {
    validateTeamName(rawName);
    const name = normalizeName(rawName);
    const current = await this.current(userId);
    if (current.name === name) return { name };
    if (!(await this.team.update(userId, { name }))) throw this.notFound();
    await this.audit.record({ action: "TEAM_MEMBER_UPDATED", outcome: "SUCCESS", actorUserId: userId, target: { type: "USER", id: userId }, detail: { fields: ["name"] } });
    return { name };
  }

  /* El correo es con lo que se entra: se pide la contraseña para que una sesión
     abierta y desatendida no baste para quedarse con la cuenta. */
  async changeEmail(userId: string, rawEmail: string, password: string): Promise<{ username: string }> {
    validateTeamEmail(rawEmail);
    const username = normalizeUsername(rawEmail);
    const current = await this.current(userId);
    const target = { type: "USER", id: userId } as const;
    if (!(await this.login.passwordMatches(userId, password))) {
      await this.audit.record({ action: "LOGIN_EMAIL_CHANGE_FAILED", outcome: "FAILURE", actorUserId: userId, target, detail: { reason: "BAD_PASSWORD" } });
      throw new ApplicationError("PASSWORD_INCORRECT", "La contraseña no es correcta");
    }
    if (current.username === username) return { username };
    await this.login.changeEmail(userId, username);
    await this.audit.record({ action: "LOGIN_EMAIL_CHANGED", outcome: "SUCCESS", actorUserId: userId, target });
    return { username };
  }

  private async current(userId: string) {
    const member = await this.team.findById(userId);
    if (!member) throw this.notFound();
    return member;
  }

  private notFound() {
    return new ApplicationError("TEAM_MEMBER_NOT_FOUND", "El miembro del equipo no existe", 404);
  }
}
