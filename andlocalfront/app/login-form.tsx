"use client";

import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { FormEvent, useState } from "react";
import Button from "./components/atoms/button";
import BrandLogo from "./components/atoms/brand-logo";
import PwaInstallButton from "./components/molecules/pwa-install-button";
import FormError from "./components/molecules/form-error";
import FormField from "./components/molecules/form-field";
import form from "./components/molecules/form-layout.module.css";
import { login, type AuthUser, type MfaStep } from "./lib/auth-api";
import { MfaVerify } from "./features/auth/mfa-panel";
import { landingFor } from "./lib/recharges-api";
import LoginWalletDeck, { type DeckState } from "./components/organisms/login-wallet-deck";
import styles from "./login-form.module.css";
import { TextInput } from "./components/atoms/text-field";
import TextButton from "./components/atoms/text-button";

type Field = "username" | "password";
const showDemoAccounts = process.env.NODE_ENV !== "production" || process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === "true";
const demoAccounts = ["prepago", "pospago", "empresa", "gestor", "admin"] as const;
const demoLoginOf = (account: (typeof demoAccounts)[number]) => `${account}@andlocal.test`;

export default function LoginForm() {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [deck, setDeck] = useState<DeckState>("idle");
  const [mfa, setMfa] = useState<MfaStep | null>(null);
  const pending = deck !== "idle";

  const fieldErrors: Partial<Record<Field, string>> = {
    ...(username.trim() ? {} : { username: "Escribe tu correo." }),
    ...(password ? {} : { password: "Escribe tu contraseña." }),
  };
  const shown = (field: Field) => (submitted ? fieldErrors[field] : undefined);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true); setError("");
    if (Object.keys(fieldErrors).length) {
      const formElement = event.currentTarget;
      requestAnimationFrame(() => (formElement.querySelector("[aria-invalid='true']") as HTMLElement | null)?.focus());
      return;
    }
    setDeck("gathering");
    try {
      const result = await login(username.trim().toLowerCase(), password);
      if (result.kind === "mfa") { setPassword(""); setMfa(result); setDeck("idle"); return; }
      await enter(result.user);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Correo o contraseña incorrectos");
      setDeck("idle");
    }
  }

  async function enter(user: AuthUser) {
    setDeck("gathering");
    const destination = await landingFor(user);
    setDeck("launching");
    window.setTimeout(() => router.push(destination), reduceMotion ? 0 : 380);
  }

  function cancelMfa() { setMfa(null); setError(""); setSubmitted(false); }

  function fillDemoAccount(account: (typeof demoAccounts)[number]) { setUsername(demoLoginOf(account)); setPassword("1234"); setError(""); }

  const reveal = (delay: number) => ({
    initial: { opacity: 0, y: 12, filter: "blur(10px)" },
    animate: { opacity: 1, y: 0, filter: "blur(0px)" },
    transition: reduceMotion ? { duration: 0 } : { duration: 0.7, ease: [0.16, 1, 0.3, 1] as const, delay },
  });

  return (
    <main className={styles.page}>
      <div className={styles.aurora} aria-hidden="true"><span /><span /><span /></div>

      <section className={styles.story} aria-labelledby="login-story-title">
        <LoginWalletDeck state={deck} />
        <div className={styles.storyText}>
          <motion.h2 id="login-story-title" {...reveal(0.55)}>
            Tus plataformas de pauta<span> En una sola billetera</span>
          </motion.h2>
          <motion.p {...reveal(0.7)}>Recarga Meta, Google y TikTok desde Ecuador, con factura local y el saldo de cada una a la vista.</motion.p>
        </div>
      </section>

      <motion.section
        className={styles.panel}
        aria-labelledby="login-title"
        initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.98, filter: "blur(8px)" }}
        animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.8, ease: [0.16, 1, 0.3, 1], delay: 0.25 }}
      >
        <div className={styles.brandRow}><div className={styles.logo}><BrandLogo /></div><PwaInstallButton /></div>
        {mfa
          ? <MfaVerify key={mfa.challengeToken} step={mfa} headingClassName={styles.heading} submitClassName={styles.submit} onCancel={cancelMfa} onDone={(result) => void enter(result.user)} />
          : <>
        <header className={styles.heading}>
          <h1 id="login-title">Inicia sesión</h1>
          <p>Clientes, gestores y administradores usan el mismo acceso.</p>
        </header>

        <form className={`${form.form} ${styles.form}`} onSubmit={submitLogin} noValidate>
          <FormField label="Correo" Icon={UserRound} error={shown("username")}>
            {({ id, describedBy, invalid }) => <TextInput id={id} name="username" autoComplete="username" inputMode="email" autoCapitalize="none" value={username} onChange={(event) => { setUsername(event.target.value); setError(""); }} placeholder="tu correo" aria-invalid={invalid} aria-describedby={describedBy} autoFocus disabled={pending} />}
          </FormField>
          <FormField label="Contraseña" Icon={LockKeyhole} error={shown("password")}>
            {({ id, describedBy, invalid }) => <>
              <TextInput id={id} name="password" type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => { setPassword(event.target.value); setError(""); }} placeholder="tu contraseña" aria-invalid={invalid} aria-describedby={describedBy} className={styles.passwordInput} disabled={pending} />
              <button type="button" className={styles.reveal} onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"} aria-pressed={showPassword}>
                {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </>}
          </FormField>
          <FormError message={error} />
          <Button variant="elevated" size="block" type="submit" className={styles.submit} disabled={pending}>{deck === "launching" ? "Entrando…" : pending ? "Verificando…" : "Continuar"}</Button>
        </form>

        {showDemoAccounts && <p className={styles.demo}>
          Probar con una cuenta demo:{" "}
          {demoAccounts.map((account, index) => <span key={account}>{index > 0 && " · "}<TextButton size="inherit" underline="hover" onClick={() => fillDemoAccount(account)} disabled={pending}>{account}</TextButton></span>)}
        </p>}
            </>}
      </motion.section>
    </main>
  );
}
