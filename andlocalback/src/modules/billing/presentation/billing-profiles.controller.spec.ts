import "reflect-metadata";
import { ValidationPipe } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { tokenClientAccess } from "../../../../test/support/client-access";
import { ROLES_KEY } from "../../auth/auth.decorators";
import type { AuthPrincipal } from "../../auth/auth.types";
import type { GetBillingBook } from "../application/use-cases/get-billing-book";
import type { ArchiveBillingProfile, SetDefaultBillingProfile } from "../application/use-cases/manage-billing-default";
import type { AddBillingProfile, UpdateBillingProfile } from "../application/use-cases/save-billing-profile";
import { BillingProfilesController } from "./billing-profiles.controller";
import { AddBillingProfileDto, SetDefaultBillingProfileDto } from "./dto/billing-profile.dto";

const client: AuthPrincipal = { userId: "u1", username: "cliente", role: "CLIENT", clientId: "c1", accountId: "a1", accountType: "PREPAGO" };
const body = { ruc: "1791122334001", name: "Pérez Hermanos", email: "pagos@perez.ec" };

function setup() {
  const useCases = { getBook: vi.fn(), add: vi.fn(), update: vi.fn(), archive: vi.fn(), setDefault: vi.fn() };
  const subject = new BillingProfilesController(
    { execute: useCases.getBook } as unknown as GetBillingBook,
    { execute: useCases.add } as unknown as AddBillingProfile,
    { execute: useCases.update } as unknown as UpdateBillingProfile,
    { execute: useCases.archive } as unknown as ArchiveBillingProfile,
    { execute: useCases.setDefault } as unknown as SetDefaultBillingProfile,
    tokenClientAccess(),
  );
  return { useCases, subject };
}

const pipe = new ValidationPipe({ whitelist: true, transform: true });
const validate = (dto: unknown, value: unknown) => pipe.transform(value, { type: "body", metatype: dto as never });

describe("libreta de facturación: controlador", () => {
  it("solo la usan los clientes", () => {
    expect(Reflect.getMetadata(ROLES_KEY, BillingProfilesController)).toEqual(["CLIENT"]);
  });

  it("cada operación va a la libreta de la sucursal a la que el cliente tiene acceso", async () => {
    const { useCases, subject } = setup();
    await subject.book(client);
    expect(useCases.getBook).toHaveBeenCalledWith({ clientId: "c1", visibleClientIds: ["c1"] });
    await subject.add(client, { ...body, makeDefault: true });
    expect(useCases.add).toHaveBeenCalledWith({ clientId: "c1", profile: body, makeDefault: true });
    await subject.update(client, "p1", body);
    expect(useCases.update).toHaveBeenCalledWith({ clientId: "c1", profileId: "p1", profile: body });
    await subject.archive(client, "p1");
    expect(useCases.archive).toHaveBeenCalledWith({ clientId: "c1", profileId: "p1" });
    await subject.setDefault(client, { profileId: null });
    expect(useCases.setDefault).toHaveBeenCalledWith({ clientId: "c1", profileId: null });
  });

  it("una sucursal ajena se rechaza sin llegar al caso de uso", async () => {
    const { useCases, subject } = setup();
    await expect(subject.book(client, "otra")).rejects.toMatchObject({ code: "BRANCH_NOT_FOUND", status: 404 });
    expect(useCases.getBook).not.toHaveBeenCalled();
  });

  it("el cuerpo se valida con mensajes en español y descarta campos de más", async () => {
    await expect(validate(AddBillingProfileDto, { ...body, ruc: 1790012345001 })).rejects.toMatchObject({ response: { message: expect.arrayContaining(["El RUC es obligatorio"]) } });
    expect(await validate(AddBillingProfileDto, { ...body, clientId: "otro" })).not.toHaveProperty("clientId");
    await expect(validate(AddBillingProfileDto, { ...body, makeDefault: true })).resolves.toMatchObject({ makeDefault: true });
    await expect(validate(SetDefaultBillingProfileDto, { profileId: null })).resolves.toMatchObject({ profileId: null });
    await expect(validate(SetDefaultBillingProfileDto, { profileId: 5 })).rejects.toBeTruthy();
  });
});
