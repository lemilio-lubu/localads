"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { BadgeCheck, Building2, CalendarClock, CircleAlert, IdCard, KeyRound, Mail, MapPin, Phone, UserCog, UserPen, UserPlus, UserRound, Wallet, type LucideIcon } from "lucide-react";
import Image from "next/image";
import { FormEvent, useEffect, useState } from "react";
import FormError from "../../components/molecules/form-error";
import ChoiceCard, { ChoiceGroup } from "../../components/molecules/choice-card";
import Field, { SelectChevron, fieldStyles } from "../../components/molecules/form-field";
import FormHeader from "../../components/molecules/form-header";
import Section from "../../components/molecules/form-section";
import form from "../../components/molecules/form-layout.module.css";
import ModalShell from "../../components/organisms/modal-shell";
import { createAdminClient, getCreditTermOptions, resetAdminClientPassword, updateAdminClient, type AdminClient, type AdminClientWithCredentials, type AdminPlatform, type SaveAdminClient } from "../../lib/admin-clients-api";
import { addCompanyBranch } from "../../lib/admin-companies-api";
import { assignClientManager, getTeam, type TeamMember } from "../../lib/team-api";
import { normalizeRuc, rucKind, validateClientFields, type ClientProfileField } from "../../lib/form-validation";
import styles from "./client-form-modal.module.css";
import { TextInput, Select } from "../../components/atoms/text-field";
import ToggleChip from "../../components/atoms/toggle-chip";
import Button from "../../components/atoms/button";
import { platformLogo } from "../../lib/platform-logos";

/* Empresa a la que se añade una sucursal: el alta no crea acceso, y la nueva
   parte de los datos de la última sucursal (comparten RUC). */
export type BranchTarget = { id: string; name: string; accessUsername: string | null; branches: AdminClient[] };

type Props = {
  client: AdminClient | null;
  /* Con empresa y sin cliente, el formulario da de alta una sucursal suya. */
  company?: BranchTarget | null;
  /* Una sucursal no tiene acceso propio: su clave se cambia en la empresa. */
  onEditCompany?: (companyId: string) => void;
  /* Cliente suelto: pasarlo a empresa con sucursales. */
  onConvert?: (client: AdminClient) => void;
  open: boolean;
  /* Solo el admin elige gestor. Un gestor se asigna a sí mismo y el backend lo
     toma del token, así que el selector le sobra y se le oculta. */
  isAdmin?: boolean;
  onClose: () => void;
  onSaved: (client: AdminClient) => void;
  onCreated?: (client: AdminClientWithCredentials) => void;
  onPasswordReset?: (client: AdminClientWithCredentials) => void;
};

const platformOptions: { value: AdminPlatform; label: string; logo: string; width: number; height: number }[] = [
  { value: "META", label: "Meta", logo: platformLogo("META"), width: 28, height: 19 },
  { value: "GOOGLE", label: "Google", logo: platformLogo("GOOGLE"), width: 22, height: 24 },
  { value: "TIKTOK", label: "TikTok", logo: platformLogo("TIKTOK"), width: 20, height: 22 },
];

/* Cada tipo dice qué implica, no solo cómo se llama: quien crea el cliente
   decide cuándo paga, y eso es lo que cambia entre uno y otro. */
const accountOptions: { value: SaveAdminClient["accountType"]; label: string; detail: string; Icon: LucideIcon }[] = [
  { value: "PREPAGO", label: "Prepago", detail: "Paga antes de cada recarga", Icon: Wallet },
  { value: "POSTPAGO", label: "Pospago", detail: "Recarga ahora, paga a crédito", Icon: CalendarClock },
];

const creditPresets = [15, 30, 45, 60];

export default function ClientFormModal({ client, company = null, onEditCompany, onConvert, open, isAdmin = false, onClose, onSaved, onCreated, onPasswordReset }: Props) {
  const reduceMotion = useReducedMotion();
  /* Sucursal nueva: parte de la última de la empresa. El nombre no, que es lo
     que la distingue. */
  const newBranch = !client && company ? company : null;
  const template = newBranch?.branches.at(-1) ?? null;
  const base = client ?? template;
  const branchOf = client?.company ?? (newBranch ? { id: newBranch.id, name: newBranch.name } : null);
  const [name, setName] = useState(client?.name ?? "");
  const [email, setEmail] = useState(base?.email ?? "");
  const [ruc, setRuc] = useState(base?.ruc ?? "");
  const [address, setAddress] = useState(base?.address ?? "");
  const [phone, setPhone] = useState(base?.phone ?? "");
  const [accountType, setAccountType] = useState<SaveAdminClient["accountType"]>(base?.account.type ?? "PREPAGO");
  const [platforms, setPlatforms] = useState<AdminPlatform[]>(base?.account.platforms ?? ["META"]);
  // Una cuenta pospago necesita al menos un dia de credito (BR-029), asi que
  // el valor inicial es valido y el campo no admite cero.
  const [creditDays, setCreditDays] = useState(base?.account.creditDays || 30);
  const [creditLimit, setCreditLimit] = useState(base?.account.creditLimit ? base.account.creditLimit.toString() : "");
  const [managerId, setManagerId] = useState(base?.manager?.id ?? "");
  const [managers, setManagers] = useState<TeamMember[]>([]);
  /* Con Migo, solo los días que tienen plazo de pago allí: otros dejarían la
     factura pospago pendiente. null: número libre, como antes. */
  const [creditTermDays, setCreditTermDays] = useState<number[] | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  /* Un campo muestra su error cuando se sale de él o al intentar guardar;
     antes, marcar en rojo lo que todavía se está escribiendo solo estorba. */
  const [touched, setTouched] = useState<Partial<Record<ClientProfileField, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [resetStep, setResetStep] = useState<"idle" | "confirm" | "pending">("idle");
  const [resetError, setResetError] = useState("");

  const fieldErrors = validateClientFields({ name, email, ruc, address, phone, accountType, creditDays, creditLimit: Number(creditLimit) });
  const shown = (field: ClientProfileField) => (submitted || touched[field]) ? fieldErrors[field] : undefined;
  const touch = (field: ClientProfileField) => () => setTouched((current) => ({ ...current, [field]: true }));
  const kind = rucKind(ruc);
  const rucDigits = normalizeRuc(ruc).length;

  /* La lista de gestores se pide solo cuando el selector va a verse; si falla,
     el formulario sigue siendo usable sin asignar gestor. */
  useEffect(() => {
    if (!open || !isAdmin) return;
    let active = true;
    getTeam({ role: "GESTOR", status: "ACTIVE" }).then((team) => { if (active) setManagers(team); }).catch(() => undefined);
    return () => { active = false; };
  }, [isAdmin, open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    getCreditTermOptions().then(({ days }) => {
      if (!active || !days?.length) return;
      setCreditTermDays(days);
      // Un cliente nuevo arranca en un plazo que existe: 30 si está, si no el primero.
      if (!client && !template) setCreditDays((current) => days.includes(current) ? current : days.includes(30) ? 30 : days[0]);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [client, open, template]);

  function togglePlatform(platform: AdminPlatform) {
    setPlatforms((current) => current.includes(platform) ? current.filter((item) => item !== platform) : [...current, platform]);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(fieldErrors).length) {
      // El foco va al primer campo con error: el lector de pantalla lo anuncia
      // y quien usa teclado no tiene que buscarlo. Se busca tras el render que
      // pinta los errores, por eso va en el siguiente frame.
      const form = event.currentTarget;
      requestAnimationFrame(() => (form.querySelector("[aria-invalid='true']") as HTMLElement | null)?.focus());
      return;
    }
    setPending(true); setError("");
    const input = { name, email, ruc: normalizeRuc(ruc), address: address.trim(), phone: phone.trim(), accountType, platforms, creditDays: accountType === "PREPAGO" ? 0 : creditDays, creditLimit: accountType === "PREPAGO" ? 0 : Number(creditLimit) };
    try {
      if (client) {
        const saved = await updateAdminClient(client.id, { ...input, expectedPlatformsVersion: client.platformsVersion });
        /* La reasignación es su propio endpoint, solo de admin: el PATCH del
           cliente no toca la cartera. Solo se llama si de verdad cambió. */
        const reassigned = isAdmin && managerId !== (client.manager?.id ?? "")
          ? { ...saved, manager: (await assignClientManager(client.id, managerId || null)).manager }
          : saved;
        onSaved(reassigned);
      } else if (newBranch) {
        onSaved(await addCompanyBranch(newBranch.id, { ...input, managerId: isAdmin ? managerId || null : undefined }));
      } else {
        const created = await createAdminClient({ ...input, managerId: isAdmin ? managerId || null : undefined });
        onSaved(created);
        onCreated?.(created);
      }
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "No fue posible guardar el cliente");
    } finally { setPending(false); }
  }

  /* Restablecer no se deshace, así que pide un segundo clic aquí mismo en vez
     de abrir otro modal encima de este. El error se queda junto al botón. */
  async function resetPassword() {
    if (!client) return;
    setResetStep("pending"); setResetError("");
    try { onPasswordReset?.(await resetAdminClientPassword(client.id)); }
    catch (reason) { setResetError(reason instanceof Error ? reason.message : "No fue posible restablecer la contraseña"); setResetStep("confirm"); }
  }

  return (
    <ModalShell open={open} labelledBy="client-form-title" className={styles.modal} onClose={onClose}>
      <FormHeader titleId="client-form-title" Icon={branchOf ? Building2 : client ? UserPen : UserPlus} eyebrow={branchOf ? `sucursal de ${branchOf.name}` : "cliente"} title={client ? client.name : newBranch ? `Nueva sucursal de ${newBranch.name}` : "Nuevo cliente"} subtitle={client ? "Editar datos, cuenta y plataformas" : newBranch ? branchesLine(newBranch.branches) : undefined} />

      {/* noValidate: el globo nativo del navegador habla con su propia voz y no
          admite estilo. El mensaje lo escribe el producto, junto a cada campo. */}
      <form className={`${form.form} ${styles.layout}`} onSubmit={submit} noValidate>
        <Section title="Identidad" className={styles.identity}>
          <div className={form.grid}>
            <Field className={form.wide} label={branchOf ? "Nombre de la sucursal" : "Nombre o razón social"} Icon={UserRound} error={shown("name")}>
              {({ id, describedBy, invalid }) => <TextInput id={id} value={name} onChange={(event) => { setName(event.target.value); setError(""); }} onBlur={touch("name")} maxLength={80} autoComplete="organization" placeholder={branchOf ? `Ej. ${branchOf.name} Centro` : "Ej. Comercial Andina S.A."} aria-invalid={invalid} aria-describedby={describedBy} />}
            </Field>
            <Field label="RUC" Icon={IdCard} error={shown("ruc")} hint={kind
              ? <span className={fieldStyles.valid}><BadgeCheck size={14} aria-hidden="true" />RUC válido · {kind}</span>
              : `${rucDigits}/13 dígitos`}>
              {({ id, describedBy, invalid }) => <TextInput id={id} className={fieldStyles.mono} value={ruc} onChange={(event) => { setRuc(event.target.value); setError(""); }} onBlur={touch("ruc")} inputMode="numeric" autoComplete="off" maxLength={17} placeholder="1790011674001" aria-invalid={invalid} aria-describedby={describedBy} />}
            </Field>
            <Field label={branchOf ? "Correo para facturas" : "Correo"} Icon={Mail} error={shown("email")} hint={branchOf ? "Solo para las facturas: se entra con el acceso de la empresa" : undefined}>
              {({ id, describedBy, invalid }) => <TextInput id={id} type="email" value={email} onChange={(event) => { setEmail(event.target.value); setError(""); }} onBlur={touch("email")} autoComplete="email" placeholder="facturacion@empresa.ec" aria-invalid={invalid} aria-describedby={describedBy} />}
            </Field>
          </div>
        </Section>

        <Section title="Cuenta">
          <ChoiceGroup label="Tipo de cuenta">
            {accountOptions.map(({ value, label, detail, Icon }) => (
              <ChoiceCard key={value} name="accountType" value={value} checked={accountType === value} onChange={() => setAccountType(value)} Icon={Icon} title={label} detail={detail} />
            ))}
          </ChoiceGroup>

          <AnimatePresence initial={false}>
            {accountType === "POSTPAGO" && (
              <motion.div
                key="credit"
                className={styles.reveal}
                initial={reduceMotion ? false : { opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, height: 0 }}
                transition={{ duration: reduceMotion ? 0 : .22, ease: [.23, 1, .32, 1] }}
              >
                <div className={styles.credit}>
                  <Field className={styles.creditLimit} label="Línea de crédito" Icon={Wallet} error={shown("creditLimit")} hint="Monto máximo para financiar recargas">
                    {({ id, describedBy, invalid }) => <><TextInput id={id} type="number" min="0.01" step="0.01" inputMode="decimal" value={creditLimit} onChange={(event) => { setCreditLimit(event.target.value); setError(""); }} onBlur={touch("creditLimit")} aria-invalid={invalid} aria-describedby={describedBy} placeholder="1000.00" /><span className={styles.suffix}>USD</span></>}
                  </Field>
                  {creditTermDays ? (
                    <Field className={styles.creditDays} label="Días de crédito" Icon={CalendarClock} error={shown("creditDays")} hint="Plazos de pago creados en Migo">
                      {({ id, describedBy, invalid }) => (
                        <>
                          <Select id={id} value={creditDays} onChange={(event) => { setCreditDays(Number(event.target.value)); setError(""); }} onBlur={touch("creditDays")} aria-invalid={invalid} aria-describedby={describedBy}>
                            {/* El plazo que ya tenía el cliente se conserva aunque falte en Migo, para no cambiarlo sin querer. */}
                            {!creditTermDays.includes(creditDays) && <option value={creditDays}>{creditDays} días (sin plazo en Migo)</option>}
                            {creditTermDays.map((days) => <option key={days} value={days}>{days} días</option>)}
                          </Select>
                          <SelectChevron />
                        </>
                      )}
                    </Field>
                  ) : (
                    <>
                      <Field label="Días de crédito" Icon={CalendarClock} error={shown("creditDays")}>
                        {({ id, describedBy, invalid }) => <><TextInput id={id} type="number" min={1} max={365} value={creditDays} onChange={(event) => { setCreditDays(Number(event.target.value)); setError(""); }} onBlur={touch("creditDays")} aria-invalid={invalid} aria-describedby={describedBy} /><span className={styles.suffix}>días</span></>}
                      </Field>
                      <div className={styles.presets} role="group" aria-label="Plazos frecuentes">
                        {creditPresets.map((days) => <ToggleChip key={days} indicator="fill" pressed={creditDays === days} onClick={() => { setCreditDays(days); setError(""); }}>{days}</ToggleChip>)}
                      </div>
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {isAdmin && (
            <Field label="Gestor responsable" Icon={UserCog}>
              {({ id, describedBy }) => (
                <>
                  <Select id={id} value={managerId} onChange={(event) => setManagerId(event.target.value)} aria-describedby={describedBy}>
                    <option value="">Sin asignar</option>
                    {managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.username}</option>)}
                  </Select>
                  <SelectChevron />
                </>
              )}
            </Field>
          )}
        </Section>

        {/* Opcionales: solo los usa Migo al dar de alta al cliente para
            facturar; sin ellos se envía un valor genérico. Grupo propio a todo
            el ancho para que Identidad y Cuenta midan lo mismo. */}
        <Section title="Facturación" className={styles.wide}>
          <div className={`${form.grid} ${styles.billing}`}>
              <Field label="Dirección" Icon={MapPin} error={shown("address")} hint="Opcional">
                {({ id, describedBy, invalid }) => <TextInput id={id} value={address} onChange={(event) => { setAddress(event.target.value); setError(""); }} onBlur={touch("address")} maxLength={200} autoComplete="street-address" placeholder="Av. Amazonas N35-17, Quito" aria-invalid={invalid} aria-describedby={describedBy} />}
              </Field>
              <Field label="Teléfono" Icon={Phone} error={shown("phone")} hint="Opcional">
                {({ id, describedBy, invalid }) => <TextInput id={id} type="tel" value={phone} onChange={(event) => { setPhone(event.target.value); setError(""); }} onBlur={touch("phone")} maxLength={20} inputMode="tel" autoComplete="tel" placeholder="0991234567" aria-invalid={invalid} aria-describedby={describedBy} />}
              </Field>
          </div>
        </Section>

        <Section title="Plataformas" className={styles.wide}>
          <div className={styles.platforms}>
            {platformOptions.map(({ value, label, logo, width, height }) => (
              <ChoiceCard key={value} type="checkbox" className={styles.platform} platform={value.toLowerCase()} checked={platforms.includes(value)} onChange={() => togglePlatform(value)} leading={<span className={styles.platformLogo} aria-hidden="true"><Image src={logo} alt="" width={width} height={height} /></span>} title={label} />
            ))}
          </div>
          {/* Solo se habla cuando hay algo que advertir. */}
          {newBranch && template && <p className={form.sectionNote}>Marcadas como en {template.name}; cámbialas si esta sucursal usa otras.</p>}
          {client
            ? <p className={form.sectionNote}>Al dar de baja una plataforma, sus recargas pendientes quedan en stop. Reactivarla conserva el saldo y requiere reanudar las recargas manualmente.</p>
            : !platforms.length && <p className={form.sectionNote}>Sin plataformas el cliente no podrá recargar hasta que habilites alguna.</p>}
        </Section>

        {client?.company && (
          <Section title="Acceso al portal" className={styles.wide}>
            <div className={styles.accessRow}><p><KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />Esta sucursal usa el acceso de la empresa {client.company.name}.</p>{onEditCompany && <Button variant="secondary" onClick={() => onEditCompany(client.company!.id)}>Ir a editar empresa</Button>}</div>
          </Section>
        )}

        {client && !client.company && onConvert && (
          <Section title="Empresa" className={styles.wide}>
            <div className={styles.accessRow}><p><Building2 size={16} strokeWidth={1.75} aria-hidden="true" />Si tiene varias sucursales, conviértelo en empresa: entrará a todas con este mismo acceso.</p><Button variant="secondary" onClick={() => onConvert(client)}>Convertir en empresa</Button></div>
          </Section>
        )}

        {client && !client.company && (
          <Section title="Acceso al portal" className={styles.wide}>
            {resetStep === "idle"
              ? <div className={styles.accessRow}><p><KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />Genera una contraseña temporal nueva.</p><Button variant="secondary" onClick={() => setResetStep("confirm")}>Restablecer contraseña</Button></div>
              : <div className={styles.resetConfirm}>
                  <p>La contraseña actual de <strong>{client.name}</strong> dejará de servir y se cerrarán sus sesiones. Los cambios sin guardar de este formulario se descartan.</p>
                  {resetError && <p className={fieldStyles.fieldError} role="alert"><CircleAlert size={14} aria-hidden="true" />{resetError}</p>}
                  <div>
                    <Button variant="ghost" disabled={resetStep === "pending"} onClick={() => { setResetStep("idle"); setResetError(""); }}>Cancelar</Button>
                    <Button variant="secondary" disabled={resetStep === "pending"} onClick={() => void resetPassword()}>{resetStep === "pending" ? "Restableciendo…" : "Sí, restablecer"}</Button>
                  </div>
                </div>}
          </Section>
        )}

        <FormError message={error} />

        <footer className={form.footer}>
          {!client && <p><KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />{newBranch
            ? `No se crea otro acceso: se entra con el de ${newBranch.name}${newBranch.accessUsername ? ` (${newBranch.accessUsername})` : ""}, que verá esta sucursal al instante.`
            : "Se generará una contraseña temporal que verás una sola vez."}</p>}
          <div>
            <Button variant="ghost" onClick={onClose}>Cancelar</Button>
            <Button variant="elevated" size="cta" type="submit" disabled={pending}>{pending ? "Guardando…" : client ? "Guardar cambios" : newBranch ? "Crear sucursal" : "Crear cliente"}</Button>
          </div>
        </footer>
      </form>
    </ModalShell>
  );
}

/* «Bogati ya tiene 3 sucursales: Norte, Sur y Centro». */
function branchesLine(branches: AdminClient[]) {
  if (!branches.length) return undefined;
  const names = branches.map((branch) => branch.name);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} y ${names.at(-1)}`;
  return `Ya tiene ${branches.length} ${branches.length === 1 ? "sucursal" : "sucursales"}: ${list}`;
}
