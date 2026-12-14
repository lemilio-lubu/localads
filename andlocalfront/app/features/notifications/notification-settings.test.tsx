import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getNotificationPreferences, setNotificationPreference, type NotificationPreferences } from "../../lib/push-api";
import { currentPushState, disablePush, enablePush, isIosWithoutInstall } from "../../lib/push-device";
import NotificationSettings from "./notification-settings";

/* «Avisos» en mi cuenta: el push de este dispositivo y qué tipos llegan por
   push y por correo. Se sustituyen la API de preferencias y el push del
   navegador (service worker y permisos no existen en jsdom). */
vi.mock("../../lib/push-api", () => ({ getNotificationPreferences: vi.fn(), setNotificationPreference: vi.fn() }));
vi.mock("../../lib/push-device", () => ({ currentPushState: vi.fn(), disablePush: vi.fn(), enablePush: vi.fn(), isIosWithoutInstall: vi.fn() }));

function preferences(overrides: Partial<NotificationPreferences> = {}): NotificationPreferences {
  return {
    pushAvailable: true, publicKey: "BPublica", emailAvailable: true,
    groups: [{ key: "payments", label: "Pagos", push: true, email: false }, { key: "recharges", label: "Recargas", push: false, email: null }],
    ...overrides,
  };
}

beforeEach(() => {
  vi.mocked(getNotificationPreferences).mockReset().mockResolvedValue(preferences());
  vi.mocked(setNotificationPreference).mockReset().mockResolvedValue(undefined);
  vi.mocked(currentPushState).mockReset().mockResolvedValue("off");
  vi.mocked(enablePush).mockReset().mockResolvedValue("on");
  vi.mocked(disablePush).mockReset().mockResolvedValue("off");
  vi.mocked(isIosWithoutInstall).mockReset().mockReturnValue(false);
});

async function setup() {
  const view = render(<NotificationSettings />);
  await act(async () => undefined);
  return view;
}
const device = () => screen.getByRole("region", { name: "Este dispositivo" });
const types = () => screen.getByRole("region", { name: "Qué te avisamos" });

describe("NotificationSettings: cargar", () => {
  it("mientras carga lo dice", () => {
    vi.mocked(getNotificationPreferences).mockReturnValue(new Promise(() => undefined));
    render(<NotificationSettings />);
    expect(screen.getByRole("heading", { level: 2, name: "Avisos" })).toBeInTheDocument();
    expect(screen.getByText("Cargando tus avisos…")).toHaveAttribute("aria-busy", "true");
  });

  it("si falla, el motivo y reintentar", async () => {
    vi.mocked(getNotificationPreferences).mockRejectedValueOnce(new Error("Sin conexión"));
    await setup();
    expect(screen.getByRole("alert")).toHaveTextContent("Sin conexión");
    expect(screen.queryByText("Cargando tus avisos…")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "reintentar" }));
    expect(await screen.findByRole("region", { name: "Este dispositivo" })).toBeInTheDocument();
    expect(getNotificationPreferences).toHaveBeenCalledTimes(2);
  });

  it("un fallo sin mensaje usa el texto por defecto", async () => {
    vi.mocked(currentPushState).mockRejectedValue("raro");
    await setup();
    expect(screen.getByRole("alert")).toHaveTextContent("No fue posible cargar tus avisos");
  });

  it("si se sale antes de empezar a cargar, no pide nada", async () => {
    const view = render(<NotificationSettings />);
    view.unmount();
    await act(async () => undefined);
    expect(getNotificationPreferences).not.toHaveBeenCalled();
  });
});

describe("NotificationSettings: este dispositivo", () => {
  it("apagado: lo dice y ofrece activar con la clave pública", async () => {
    await setup();
    expect(within(device()).getByRole("status")).toHaveTextContent("Apagados. Los avisos solo se ven en la campana.");
    await userEvent.click(screen.getByRole("button", { name: "activar avisos en este dispositivo" }));
    expect(enablePush).toHaveBeenCalledWith("BPublica");
    expect(within(device()).getByRole("status")).toHaveTextContent("Activados. Te llegan aunque no tengas la app abierta.");
    expect(screen.getByRole("button", { name: "desactivar en este dispositivo" })).toBeInTheDocument();
  });

  it("encendido: ofrece desactivar", async () => {
    vi.mocked(currentPushState).mockResolvedValue("on");
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "desactivar en este dispositivo" }));
    expect(disablePush).toHaveBeenCalledOnce();
    expect(within(device()).getByRole("status")).toHaveTextContent("Apagados.");
  });

  it("mientras cambia, el botón espera", async () => {
    vi.mocked(enablePush).mockReturnValue(new Promise(() => undefined));
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "activar avisos en este dispositivo" }));
    expect(screen.getByRole("button", { name: "un momento…" })).toBeDisabled();
  });

  it("si no se puede cambiar, dice por qué", async () => {
    vi.mocked(enablePush).mockRejectedValueOnce(new Error("Permiso denegado")).mockRejectedValueOnce("raro");
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "activar avisos en este dispositivo" }));
    expect(within(device()).getByRole("alert")).toHaveTextContent("Permiso denegado");
    await userEvent.click(screen.getByRole("button", { name: "activar avisos en este dispositivo" }));
    expect(within(device()).getByRole("alert")).toHaveTextContent("No fue posible cambiar los avisos de este dispositivo");
  });

  it("bloqueado en el navegador: explica cómo permitirlo y no ofrece botón", async () => {
    vi.mocked(currentPushState).mockResolvedValue("denied");
    await setup();
    expect(within(device()).getByRole("status")).toHaveTextContent("Bloqueados en el navegador.");
    expect(within(device()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("sin push en el navegador; en iPhone sin instalar, cómo instalar", async () => {
    vi.mocked(currentPushState).mockResolvedValue("unsupported");
    vi.mocked(isIosWithoutInstall).mockReturnValue(true);
    await setup();
    expect(within(device()).getByRole("status")).toHaveTextContent("Este navegador no permite avisos fuera de la app.");
    expect(within(device()).getByText(/En iPhone y iPad, primero instala la app/)).toBeInTheDocument();
  });

  it("sin push y no es iPhone: no hay pista de instalar", async () => {
    vi.mocked(currentPushState).mockResolvedValue("unsupported");
    await setup();
    expect(within(device()).queryByText(/En iPhone y iPad/)).not.toBeInTheDocument();
  });

  it("si el servidor aún no tiene push, lo dice y no ofrece activarlo", async () => {
    vi.mocked(getNotificationPreferences).mockResolvedValue(preferences({ pushAvailable: false }));
    await setup();
    expect(within(device()).getByRole("status")).toHaveTextContent("Los avisos en el dispositivo todavía no están disponibles.");
    expect(within(device()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("sin clave pública no intenta activar", async () => {
    vi.mocked(getNotificationPreferences).mockResolvedValue(preferences({ publicKey: null }));
    await setup();
    await userEvent.click(screen.getByRole("button", { name: "activar avisos en este dispositivo" }));
    expect(enablePush).not.toHaveBeenCalled();
  });
});

describe("NotificationSettings: qué te avisamos", () => {
  it("con correo: dos columnas, y solo los tipos que van por correo tienen casilla de correo", async () => {
    await setup();
    expect(types()).toHaveTextContent("Por correo solo va lo importante, al correo de tu empresa.");
    expect(types()).not.toHaveTextContent("Los correos todavía no están activos");
    const group = within(types()).getByRole("group", { name: "Qué te avisamos" });
    expect(group).toHaveClass("withEmail");
    expect(within(group).getByRole("checkbox", { name: "Pagos: en el dispositivo" })).toBeChecked();
    expect(within(group).getByRole("checkbox", { name: "Pagos: por correo" })).not.toBeChecked();
    expect(within(group).getByRole("checkbox", { name: "Recargas: en el dispositivo" })).not.toBeChecked();
    expect(within(group).queryByRole("checkbox", { name: "Recargas: por correo" })).not.toBeInTheDocument();
  });

  it("si el correo aún no está activo, avisa de que la elección se guarda", async () => {
    vi.mocked(getNotificationPreferences).mockResolvedValue(preferences({ emailAvailable: false }));
    await setup();
    expect(types()).toHaveTextContent("Los correos todavía no están activos: tu elección se guarda para cuando lo estén.");
  });

  it("sin ningún aviso por correo, una sola columna", async () => {
    vi.mocked(getNotificationPreferences).mockResolvedValue(preferences({ groups: [{ key: "team", label: "Equipo", push: true, email: null }] }));
    await setup();
    expect(types()).toHaveTextContent("Lo marcado te llega como notificación al celular o la computadora donde activaste los avisos.");
    expect(within(types()).getByRole("group")).not.toHaveClass("withEmail");
    expect(within(types()).queryByText("correo")).not.toBeInTheDocument();
  });

  it("marcar guarda en el servidor y la casilla cambia cuando confirma", async () => {
    let confirm: () => void = () => undefined;
    vi.mocked(setNotificationPreference).mockReturnValue(new Promise((done) => { confirm = () => done(undefined); }));
    await setup();
    const email = screen.getByRole("checkbox", { name: "Pagos: por correo" });
    await userEvent.click(email);
    expect(setNotificationPreference).toHaveBeenCalledWith("payments", "email", true);
    expect(email).not.toBeChecked();
    expect(email.closest("label")).toHaveClass("saving");
    await userEvent.click(screen.getByRole("checkbox", { name: "Recargas: en el dispositivo" }));
    expect(setNotificationPreference).toHaveBeenCalledOnce();
    await act(async () => confirm());
    expect(email).toBeChecked();
    expect(email.closest("label")).not.toHaveClass("saving");
  });

  it("desmarcar el push de un tipo lo guarda apagado", async () => {
    await setup();
    await userEvent.click(screen.getByRole("checkbox", { name: "Pagos: en el dispositivo" }));
    expect(setNotificationPreference).toHaveBeenCalledWith("payments", "push", false);
    expect(screen.getByRole("checkbox", { name: "Pagos: en el dispositivo" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Recargas: en el dispositivo" })).not.toBeChecked();
  });

  it("mientras guarda una, la de correo tampoco se puede cambiar", async () => {
    vi.mocked(setNotificationPreference).mockReturnValue(new Promise(() => undefined));
    await setup();
    await userEvent.click(screen.getByRole("checkbox", { name: "Pagos: en el dispositivo" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Pagos: por correo" }));
    expect(setNotificationPreference).toHaveBeenCalledOnce();
  });

  it("si no se guarda, la casilla queda como estaba y se dice por qué", async () => {
    vi.mocked(setNotificationPreference).mockRejectedValueOnce(new Error("Sin permiso")).mockRejectedValueOnce("raro");
    await setup();
    await userEvent.click(screen.getByRole("checkbox", { name: "Pagos: por correo" }));
    expect(within(types()).getByRole("alert")).toHaveTextContent("Sin permiso");
    expect(screen.getByRole("checkbox", { name: "Pagos: por correo" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: "Pagos: por correo" }));
    expect(within(types()).getByRole("alert")).toHaveTextContent("No fue posible guardar la preferencia");
  });
});
