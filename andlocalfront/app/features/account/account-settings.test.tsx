import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { usePathname, useRouter as routerOf } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { authUser } from "../../../test/fixtures-clientes";
import { useAccountUser } from "../../lib/account-user";
import { getCurrentUser, refreshSession, type AuthUser } from "../../lib/auth-api";
import { landingFor } from "../../lib/recharges-api";
import AccountSettings from "./account-settings";

vi.mock("../../lib/auth-api", () => ({ getCurrentUser: vi.fn(), refreshSession: vi.fn() }));
vi.mock("../../lib/recharges-api", () => ({ landingFor: vi.fn() }));

function Section() {
  const { user, reload } = useAccountUser();
  return <><p>Hola, {user.displayName}</p><button type="button" onClick={() => void reload()}>recargar</button></>;
}

const router = routerOf();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(usePathname).mockReturnValue("/cuenta/perfil");
});

describe("AccountSettings: el marco de «mi cuenta»", () => {
  it("con sesión ya conocida pinta la sección con el usuario y marca la pestaña actual", async () => {
    vi.mocked(getCurrentUser).mockReturnValue(authUser());
    render(<AccountSettings><Section /></AccountSettings>);
    expect(screen.getByRole("heading", { level: 1, name: "Mi cuenta" })).toBeInTheDocument();
    expect(await screen.findByText("Hola, Lucía Admin")).toBeInTheDocument();
    expect(refreshSession).not.toHaveBeenCalled();
    const nav = screen.getByRole("navigation", { name: "Mi cuenta" });
    expect(nav).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "perfil" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "seguridad" })).toHaveAttribute("href", "/cuenta/seguridad");
    expect(screen.getByRole("link", { name: "seguridad" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "avisos" })).toHaveAttribute("href", "/cuenta/avisos");
    expect(screen.queryByRole("link", { name: "facturación" })).not.toBeInTheDocument();
  });

  it("solo el cliente ve la pestaña de facturación", async () => {
    vi.mocked(getCurrentUser).mockReturnValue(authUser({ role: "CLIENT", clientId: "c1" }));
    render(<AccountSettings><Section /></AccountSettings>);
    expect(await screen.findByRole("link", { name: "facturación" })).toHaveAttribute("href", "/cuenta/facturacion");
  });

  it("mientras resuelve la sesión dice que está cargando y no ofrece volver", () => {
    vi.mocked(getCurrentUser).mockReturnValue(null);
    vi.mocked(refreshSession).mockReturnValue(new Promise(() => undefined));
    render(<AccountSettings><Section /></AccountSettings>);
    expect(screen.getByText("Cargando tu cuenta…")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByRole("button", { name: "volver" })).not.toBeInTheDocument();
  });

  it("sin sesión conocida la recupera del servidor", async () => {
    vi.mocked(getCurrentUser).mockReturnValue(null);
    vi.mocked(refreshSession).mockResolvedValue(authUser({ displayName: "Ana" }));
    render(<AccountSettings><Section /></AccountSettings>);
    expect(await screen.findByText("Hola, Ana")).toBeInTheDocument();
  });

  it("sin sesión manda al login", async () => {
    vi.mocked(getCurrentUser).mockReturnValue(null);
    vi.mocked(refreshSession).mockResolvedValue(null);
    render(<AccountSettings><Section /></AccountSettings>);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/"));
    expect(screen.getByText("Cargando tu cuenta…")).toBeInTheDocument();
  });

  it("con la clave temporal manda a cambiarla", async () => {
    vi.mocked(getCurrentUser).mockReturnValue(authUser({ mustChangePassword: true }));
    render(<AccountSettings><Section /></AccountSettings>);
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith("/cambiar-contrasena"));
    expect(screen.queryByText(/Hola/)).not.toBeInTheDocument();
  });

  it("si se desmonta antes de saber la sesión, no hace nada", async () => {
    let finish!: (user: AuthUser | null) => void;
    vi.mocked(getCurrentUser).mockReturnValue(null);
    vi.mocked(refreshSession).mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const { unmount } = render(<AccountSettings><Section /></AccountSettings>);
    unmount();
    await act(async () => finish(null));
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("volver lleva al inicio que le toca a ese usuario", async () => {
    const user = authUser();
    vi.mocked(getCurrentUser).mockReturnValue(user);
    vi.mocked(landingFor).mockResolvedValue("/admin");
    render(<AccountSettings><Section /></AccountSettings>);
    await userEvent.click(await screen.findByRole("button", { name: "volver" }));
    expect(landingFor).toHaveBeenCalledWith(user);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith("/admin"));
  });

  it("una sección puede recargar el usuario tras cambiarlo; si la sesión ya no está, conserva el que tenía", async () => {
    vi.mocked(getCurrentUser).mockReturnValue(authUser());
    vi.mocked(refreshSession).mockResolvedValueOnce(authUser({ displayName: "Lucía Nueva" })).mockResolvedValueOnce(null);
    render(<AccountSettings><Section /></AccountSettings>);
    await userEvent.click(await screen.findByRole("button", { name: "recargar" }));
    expect(await screen.findByText("Hola, Lucía Nueva")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "recargar" }));
    await waitFor(() => expect(refreshSession).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Hola, Lucía Nueva")).toBeInTheDocument();
  });
});
