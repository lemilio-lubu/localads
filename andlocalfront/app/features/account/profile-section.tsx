"use client";

import { Trash2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import Avatar from "../../components/atoms/avatar";
import Button from "../../components/atoms/button";
import { useAccountUser } from "../../lib/account-user";
import { avatarAccept, avatarFileProblem, removeMyAvatar, uploadMyAvatar } from "../../lib/avatar-api";
import { reloadMyAvatar, useMyAvatar } from "../../lib/use-my-avatar";
import EditableData from "./editable-data";
import section from "./section.module.css";
import styles from "./profile-section.module.css";

/** Sección «perfil»: la imagen, el nombre y el acceso. */
export default function ProfileSection() {
  const { user } = useAccountUser();
  const url = useMyAvatar();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function run(kind: "upload" | "remove", change: () => Promise<void>, done: string) {
    setBusy(kind); setError(""); setMessage("");
    try {
      await change();
      await reloadMyAvatar();
      setMessage(done);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible cambiar la imagen");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  function choose(file: File | undefined) {
    if (!file) return;
    const problem = avatarFileProblem(file);
    if (problem) { setError(problem); setMessage(""); if (input.current) input.current.value = ""; return; }
    void run("upload", () => uploadMyAvatar(file), "Imagen guardada.");
  }

  return <section aria-labelledby="section-title">
    <header className={section.heading}><h2 id="section-title">Perfil</h2><p>Tu imagen y los datos con los que entras.</p></header>
    <div className={styles.editor}>
      <Avatar name={user.displayName} src={url} size="large" />
      <div className={styles.controls}>
        <input ref={input} type="file" accept={avatarAccept} hidden onChange={(event) => choose(event.target.files?.[0])} />
        <div className={styles.actions}>
          <Button variant="secondary" disabled={busy !== null} onClick={() => input.current?.click()}><Upload size={16} aria-hidden="true" />{busy === "upload" ? "guardando…" : url ? "cambiar imagen" : "subir imagen"}</Button>
          {url && <Button variant="ghost" disabled={busy !== null} onClick={() => void run("remove", removeMyAvatar, "Imagen quitada. Se ven tus iniciales.")}><Trash2 size={16} aria-hidden="true" />{busy === "remove" ? "quitando…" : "quitar"}</Button>}
        </div>
        <p className={section.hint}>JPG, PNG o WEBP · hasta 2 MB</p>
        <p className={section.message} role="status">{message}</p>
        {error && <p className={section.error} role="alert">{error}</p>}
      </div>
    </div>
    <EditableData />
  </section>;
}
