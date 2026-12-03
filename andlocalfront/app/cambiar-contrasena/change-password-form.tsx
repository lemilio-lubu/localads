"use client";

import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import Button from "../components/atoms/button";
import BrandLogo from "../components/atoms/brand-logo";
import { enterTransition } from "../design-system/motion";
import PasswordForm from "../features/auth/password-form";
import { getCurrentUser, refreshSession } from "../lib/auth-api";
import styles from "./change-password-form.module.css";

/** Primer acceso: cambiar la clave temporal. El cambio voluntario vive en «mi cuenta». */
export default function ChangePasswordForm() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [username, setUsername] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  /* Con la clave temporal el backend responde PASSWORD_CHANGE_REQUIRED en todo
     lo demás, así que esta pantalla no tiene salida lateral. Sin sesión, al
     login; con una clave propia (un enlace o aviso anterior), a «mi cuenta». */
  useEffect(() => {
    let active = true;
    const known = getCurrentUser();
    void (known ? Promise.resolve(known) : refreshSession()).then((user) => {
      if (!active) return;
      if (!user) { router.replace("/"); return; }
      if (!user.mustChangePassword) { router.replace("/cuenta/seguridad"); return; }
      setUsername(user.username);
    });
    return () => { active = false; };
  }, [router]);

  if (done) return <main className={styles.page}><section className={styles.card}>
    <div className={styles.logo}><BrandLogo /></div>
    <div className={styles.heading}><p>listo</p><h1>contraseña actualizada</h1><span>Se cerraron las sesiones abiertas. Entra de nuevo con tu contraseña.</span></div>
    <Button variant="elevated" size="block" onClick={() => router.replace("/")}>ir a iniciar sesión</Button>
  </section></main>;

  if (!username) return null;
  return <main className={styles.page}>
    <motion.section className={styles.card} aria-labelledby="change-title"
      initial={reduceMotion ? false : { opacity: 0, transform: "translateY(8px)" }}
      animate={{ opacity: 1, transform: "translateY(0px)" }}
      transition={reduceMotion ? { duration: 0 } : enterTransition}>
      <div className={styles.logo}><BrandLogo /></div>
      <div className={styles.heading}>
        <p>primer acceso</p>
        <h1 id="change-title">cambia tu contraseña</h1>
        <span>Entraste como {username} con una contraseña temporal. Elige una propia para poder operar.</span>
      </div>
      <div className={styles.form}><PasswordForm currentLabel="Contraseña temporal" differentFrom="temporal" onDone={() => setDone(true)} /></div>
    </motion.section>
  </main>;
}
