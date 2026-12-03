import { PrismaClient } from "../src/database/prisma-client";
import { Reflector } from "@nestjs/core";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaService } from "../src/database/prisma.service";
import { ROLES_KEY } from "../src/modules/auth/auth.decorators";
import { PasswordService } from "../src/modules/auth/password.service";
import { TeamMemberDetailView } from "../src/modules/team/application/ports/team.repository";
import { ManageOwnProfile } from "../src/modules/team/application/use-cases/manage-own-profile";
import { PrismaOwnLogin } from "../src/modules/team/infrastructure/prisma-own-login";
import { OwnProfileController } from "../src/modules/team/presentation/own-profile.controller";
import { createTestDatabase } from "./support/postgres-test-database";
import { recordingAudit } from "./support/security-audit";
import { testPrismaClient } from "./support/prisma-client";

const member = { id: "a1", username: "ana@example.test", name: "Ana", role: "ADMIN" } as TeamMemberDetailView;

describe("el perfil propio del equipo", () => {
  const setup = (found: TeamMemberDetailView | null = member) => {
    const team = { findById: vi.fn().mockResolvedValue(found), update: vi.fn().mockResolvedValue(found) };
    const login = { passwordMatches: vi.fn().mockResolvedValue(true), changeEmail: vi.fn().mockResolvedValue(undefined) };
    const audit = recordingAudit();
    return { team, login, audit, profile: new ManageOwnProfile(team, login, audit) };
  };

  it("cambia el nombre, limpio, y lo registra sin su valor", async () => {
    const { team, audit, profile } = setup();
    const record = vi.spyOn(audit, "record");
    expect(await profile.rename("a1", "  Ana   María ")).toEqual({ name: "Ana María" });
    expect(team.update).toHaveBeenCalledWith("a1", { name: "Ana María" });
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: "TEAM_MEMBER_UPDATED", detail: { fields: ["name"] } }));
  });

  it("el mismo nombre no escribe nada y uno inválido se rechaza", async () => {
    const { team, profile } = setup();
    await profile.rename("a1", "Ana");
    await expect(profile.rename("a1", " x ")).rejects.toMatchObject({ code: "INVALID_TEAM_NAME" });
    expect(team.update).not.toHaveBeenCalled();
  });

  it("cambia el correo solo con la contraseña correcta", async () => {
    const { login, audit, profile } = setup();
    const record = vi.spyOn(audit, "record");
    expect(await profile.changeEmail("a1", " Nueva@Example.test ", "clave")).toEqual({ username: "nueva@example.test" });
    expect(login.changeEmail).toHaveBeenCalledWith("a1", "nueva@example.test");
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_EMAIL_CHANGED", outcome: "SUCCESS" }));
  });

  it("con la contraseña incorrecta no cambia y queda registrado", async () => {
    const { login, audit, profile } = setup();
    const record = vi.spyOn(audit, "record");
    login.passwordMatches.mockResolvedValue(false);
    await expect(profile.changeEmail("a1", "nueva@example.test", "mala")).rejects.toMatchObject({ code: "PASSWORD_INCORRECT", status: 400 });
    expect(login.changeEmail).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: "LOGIN_EMAIL_CHANGE_FAILED" }));
  });

  it("el mismo correo no cambia nada; uno inválido o alguien que no es del equipo se rechaza", async () => {
    const { login, profile } = setup();
    await profile.changeEmail("a1", "ana@example.test", "clave");
    await expect(profile.changeEmail("a1", "no-es-correo", "clave")).rejects.toMatchObject({ code: "INVALID_USERNAME" });
    expect(login.changeEmail).not.toHaveBeenCalled();
    await expect(setup(null).profile.rename("a1", "Otro")).rejects.toMatchObject({ status: 404 });
    await expect(setup(null).profile.changeEmail("a1", "x@example.test", "clave")).rejects.toMatchObject({ status: 404 });
  });

  it("el nombre es del equipo, el correo solo del admin y el cliente no entra en ninguno", () => {
    const roles = (method: "rename" | "changeEmail") => new Reflector().get<string[]>(ROLES_KEY, OwnProfileController.prototype[method]);
    expect(roles("rename")).toEqual(["ADMIN", "GESTOR"]);
    expect(roles("changeEmail")).toEqual(["ADMIN"]);
  });
});

describe("PrismaOwnLogin", () => {
  let testDatabase: Awaited<ReturnType<typeof createTestDatabase>>;
  let prisma: PrismaClient;
  let login: PrismaOwnLogin;
  const passwords = new PasswordService();

  beforeAll(async () => {
    testDatabase = await createTestDatabase("own_profile");
    prisma = testPrismaClient(testDatabase.url);
    login = new PrismaOwnLogin(prisma as PrismaService, passwords);
    await prisma.authUser.create({ data: { id: "own-1", username: "own1@example.test", passwordHash: await passwords.hash("clave buena"), role: "ADMIN" } });
    await prisma.authUser.create({ data: { id: "own-2", username: "own2@example.test", passwordHash: "x", role: "ADMIN" } });
  });

  beforeEach(() => prisma.outboxEvent.deleteMany());

  afterAll(async () => {
    await prisma.$disconnect();
    await testDatabase.drop();
  });

  it("compara la contraseña del propio usuario", async () => {
    expect(await login.passwordMatches("own-1", "clave buena")).toBe(true);
    expect(await login.passwordMatches("own-1", "otra")).toBe(false);
    expect(await login.passwordMatches("no-existe", "clave buena")).toBe(false);
  });

  it("cambia el correo y deja el aviso de seguridad", async () => {
    await login.changeEmail("own-1", "nuevo@example.test");
    expect((await prisma.authUser.findUniqueOrThrow({ where: { id: "own-1" } })).username).toBe("nuevo@example.test");
    expect(await prisma.outboxEvent.count({ where: { type: "security.login_email_changed" } })).toBe(1);
  });

  it("un correo ya usado se rechaza y no deja aviso", async () => {
    await expect(login.changeEmail("own-1", "own2@example.test")).rejects.toMatchObject({ code: "USERNAME_TAKEN" });
    expect(await prisma.outboxEvent.count()).toBe(0);
  });
});
