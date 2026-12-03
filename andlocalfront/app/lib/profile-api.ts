import { apiErrorMessage } from "./api-error";
import { authenticatedFetch } from "./auth-api";

async function send(method: "PATCH" | "PUT", path: string, body: object) {
  const response = await authenticatedFetch(`/api/v1/me/profile${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error(apiErrorMessage(response, await response.json().catch(() => null), "No fue posible guardar el cambio"));
}

export const renameMe = (name: string) => send("PATCH", "", { name });
export const changeMyEmail = (email: string, password: string) => send("PUT", "/email", { email, password });
