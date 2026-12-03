"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Button from "../../components/atoms/button";
import MfaSettings from "../auth/mfa-settings";
import PasswordForm from "../auth/password-form";
import section from "./section.module.css";
import styles from "./security-section.module.css";

/** Sección «seguridad»: la contraseña (el formulario solo al pedirlo) y el doble factor. */
export default function SecuritySection() {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [done, setDone] = useState(false);

  /* Cambiarla cierra las sesiones, también esta: solo queda volver a entrar. */
  if (done) return <section aria-labelledby="section-title">
    <header className={section.heading} role="status"><h2 id="section-title">Contraseña actualizada</h2><p>Se cerraron las sesiones abiertas. Entra de nuevo con tu contraseña.</p></header>
    <Button className={styles.login} variant="elevated" onClick={() => router.replace("/")}>ir a iniciar sesión</Button>
  </section>;

  return <section aria-labelledby="section-title">
    <header className={section.heading}><h2 id="section-title">Seguridad</h2><p>Cómo proteges el acceso a tu cuenta.</p></header>
    <div className={styles.password}>
      <div className={section.row}>
        <div><h3>Contraseña</h3><p className={section.hint}>Al cambiarla se cierran las sesiones abiertas.</p></div>
        <Button variant="secondary" aria-expanded={editing} aria-controls="password-form" onClick={() => setEditing((value) => !value)}>{editing ? "cancelar" : "cambiar"}</Button>
      </div>
      <div id="password-form">{editing && <PasswordForm currentLabel="Contraseña actual" differentFrom="actual" onDone={() => setDone(true)} />}</div>
    </div>
    <MfaSettings />
  </section>;
}
