import { redirect } from "next/navigation";

/* Los enlaces anteriores a «mi cuenta» siguen llevando a su sección. */
export default function NotificationSettingsPage() {
  redirect("/cuenta/avisos");
}
