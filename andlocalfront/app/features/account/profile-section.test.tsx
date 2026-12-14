import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authUser } from "../../../test/fixtures-clientes";
import { AccountUserContext } from "../../lib/account-user";
import { getCurrentUser } from "../../lib/auth-api";
import { fetchMyAvatar, removeMyAvatar, uploadMyAvatar } from "../../lib/avatar-api";
import ProfileSection from "./profile-section";

/* La regla del archivo (tipo y tamaño) es la de verdad; solo se sustituyen las
   llamadas al servidor. La copia del avatar (use-my-avatar) es una por usuario,
   así que cada prueba entra con un usuario distinto para empezar de cero. */
vi.mock("../../lib/avatar-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../lib/avatar-api")>();
  return { avatarAccept: actual.avatarAccept, avatarFileProblem: actual.avatarFileProblem, fetchMyAvatar: vi.fn(), removeMyAvatar: vi.fn(), uploadMyAvatar: vi.fn() };
});
vi.mock("../../lib/auth-api", () => ({ getCurrentUser: vi.fn() }));
vi.mock("../../lib/profile-api", () => ({ changeMyEmail: vi.fn(), renameMe: vi.fn() }));

let userNumber = 0;

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => "blob:avatar");
  URL.revokeObjectURL = vi.fn();
});

beforeEach(() => {
  vi.resetAllMocks();
  userNumber += 1;
  vi.mocked(getCurrentUser).mockReturnValue(authUser({ userId: `u${userNumber}` }));
  vi.mocked(fetchMyAvatar).mockResolvedValue(null);
});

function setup() {
  const view = render(<AccountUserContext value={{ user: authUser(), reload: vi.fn() }}><ProfileSection /></AccountUserContext>);
  const input = view.container.querySelector<HTMLInputElement>("input[type=file]")!;
  return { ...view, input };
}

const image = (type = "image/png", size = 1024) => new File([new Uint8Array(size)], "logo.png", { type });

describe("ProfileSection: la imagen de perfil", () => {
  it("sin imagen enseña las iniciales y ofrece subir una", async () => {
    setup();
    expect(screen.getByRole("heading", { name: "Perfil" })).toBeInTheDocument();
    expect(screen.getByText("LA")).toBeInTheDocument();
    await waitFor(() => expect(fetchMyAvatar).toHaveBeenCalled());
    expect(screen.getByRole("button", { name: "subir imagen" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "quitar" })).not.toBeInTheDocument();
    expect(screen.getByText("JPG, PNG o WEBP · hasta 2 MB")).toBeInTheDocument();
    /* Los datos editables van debajo. */
    expect(screen.getByRole("button", { name: "editar nombre" })).toBeInTheDocument();
  });

  it("el botón abre el selector de archivos", async () => {
    const { input } = setup();
    const click = vi.spyOn(input, "click");
    await userEvent.click(screen.getByRole("button", { name: "subir imagen" }));
    expect(click).toHaveBeenCalledOnce();
  });

  it("con imagen la enseña y ofrece cambiarla o quitarla", async () => {
    vi.mocked(fetchMyAvatar).mockResolvedValue(new Blob(["x"], { type: "image/png" }));
    setup();
    expect(await screen.findByRole("button", { name: "cambiar imagen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "quitar" })).toBeInTheDocument();
    expect(screen.queryByText("LA")).not.toBeInTheDocument();
  });

  it("subir una imagen válida la guarda, la vuelve a pedir y lo confirma", async () => {
    vi.mocked(uploadMyAvatar).mockResolvedValue(undefined);
    const { input } = setup();
    await waitFor(() => expect(fetchMyAvatar).toHaveBeenCalledOnce());
    vi.mocked(fetchMyAvatar).mockResolvedValue(new Blob(["x"], { type: "image/png" }));
    const file = image();
    await userEvent.upload(input, file);
    expect(uploadMyAvatar).toHaveBeenCalledWith(file);
    expect(await screen.findByText("Imagen guardada.")).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "cambiar imagen" })).toBeEnabled();
    expect(input.value).toBe("");
  });

  it("mientras sube, los botones se bloquean y dice «guardando…»", async () => {
    vi.mocked(uploadMyAvatar).mockReturnValue(new Promise(() => undefined));
    const { input } = setup();
    await userEvent.upload(input, image());
    expect(screen.getByRole("button", { name: "guardando…" })).toBeDisabled();
  });

  it.each([
    [image("image/gif"), "La imagen debe ser JPG, PNG o WEBP."],
    [image("image/png", 2 * 1024 * 1024 + 1), "La imagen supera el límite de 2 MB."],
  ])("un archivo que no vale se avisa sin subirlo", async (file, message) => {
    const { input } = setup();
    await userEvent.setup({ applyAccept: false }).upload(input, file);
    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(uploadMyAvatar).not.toHaveBeenCalled();
    expect(input.value).toBe("");
  });

  it("si la subida falla, el error de la API queda a la vista", async () => {
    vi.mocked(uploadMyAvatar).mockRejectedValueOnce(new Error("La imagen supera el límite de 2 MB.")).mockRejectedValueOnce("x");
    const { input } = setup();
    await userEvent.upload(input, image());
    expect(await screen.findByRole("alert")).toHaveTextContent("La imagen supera el límite de 2 MB.");
    await userEvent.upload(input, image());
    expect(await screen.findByRole("alert")).toHaveTextContent("No fue posible cambiar la imagen");
  });

  it("quitar la imagen vuelve a las iniciales y lo dice", async () => {
    vi.mocked(fetchMyAvatar).mockResolvedValueOnce(new Blob(["x"], { type: "image/png" })).mockResolvedValue(null);
    let finish!: () => void;
    vi.mocked(removeMyAvatar).mockReturnValue(new Promise((resolve) => { finish = () => resolve(); }));
    setup();
    await userEvent.click(await screen.findByRole("button", { name: "quitar" }));
    expect(screen.getByRole("button", { name: "quitando…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "cambiar imagen" })).toBeDisabled();
    finish();
    expect(await screen.findByText("Imagen quitada. Se ven tus iniciales.")).toHaveAttribute("role", "status");
    expect(screen.getByRole("button", { name: "subir imagen" })).toBeInTheDocument();
    expect(screen.getByText("LA")).toBeInTheDocument();
  });

  it("cancelar el selector sin elegir archivo no hace nada", async () => {
    const { input } = setup();
    fireEvent.change(input, { target: { files: [] } });
    expect(uploadMyAvatar).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("ProfileSection: salir a mitad de una subida", () => {
  it("si se sale de la pantalla mientras sube, terminar no rompe nada", async () => {
    let finish!: () => void;
    vi.mocked(uploadMyAvatar).mockReturnValue(new Promise((resolve) => { finish = () => resolve(); }));
    const { input, unmount } = setup();
    await userEvent.upload(input, image());
    unmount();
    await act(async () => finish());
    expect(fetchMyAvatar).toHaveBeenCalled();
  });
});
