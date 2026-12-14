"use client";

import { BadgeCheck, Building2, FileText, CalendarClock, CircleAlert, IdCard, KeyRound, Mail, PlusCircle, UserCog, UserRound, Wallet } from "lucide-react";
import Image from "next/image";
import { FormEvent, useEffect, useState } from "react";
import Button from "../../components/atoms/button";
import { Select, TextInput } from "../../components/atoms/text-field";
import ChoiceCard, { ChoiceGroup } from "../../components/molecules/choice-card";
import FormError from "../../components/molecules/form-error";
import Field, { SelectChevron, fieldStyles } from "../../components/molecules/form-field";
import FormHeader from "../../components/molecules/form-header";
import form from "../../components/molecules/form-layout.module.css";
import Section from "../../components/molecules/form-section";
import ModalShell from "../../components/organisms/modal-shell";
import { getCreditTermOptions, type AdminAccountType, type AdminPlatform } from "../../lib/admin-clients-api";
import { CompanyRequestError, createAdminCompany, getAdminCompany, resetAdminCompanyPassword, updateAdminCompany, type AdminCompany, type AdminCompanyWithCredentials } from "../../lib/admin-companies-api";
import { normalizeRuc, rucKind, validateClientFields, validateTeamEmail, type ClientProfileField } from "../../lib/form-validation";
import { getTeam, type TeamMember } from "../../lib/team-api";
import clientStyles from "./client-form-modal.module.css";
import styles from "./company-form-modal.module.css";
import { platformLogo } from "../../lib/platform-logos";

type Props = {
  /* Sin id, crea una empresa nueva con sus sucursales; con id, la edita. */
  companyId: string | null;
  isAdmin?: boolean;
  onClose: () => void;
  onCreated?: (company: AdminCompanyWithCredentials) => void;
  onSaved?: (company: AdminCompany) => void;
  onPasswordReset?: (company: AdminCompanyWithCredentials) => void;
};

type Branch = { name: string; ruc: string; email: string; accountType: AdminAccountType; platforms: AdminPlatform[]; creditDays: number; creditLimit: string };

const platformOptions: { value: AdminPlatform; label: string; logo: string; width: number; height: number }[] = [
  { value: "META", label: "Meta", logo: platformLogo("META"), width: 28, height: 19 },
  { value: "GOOGLE", label: "Google", logo: platformLogo("GOOGLE"), width: 22, height: 24 },
  { value: "TIKTOK", label: "TikTok", logo: platformLogo("TIKTOK"), width: 20, height: 22 },
];

const MAX_BRANCHES = 20;
const emptyBranch = (creditDays = 30): Branch => ({ name: "", ruc: "", email: "", accountType: "PREPAGO", platforms: ["META"], creditDays, creditLimit: "" });
const branchErrors = (branch: Branch) => validateClientFields({ ...branch, creditLimit: Number(branch.creditLimit) });

export default function CompanyFormModal({ companyId, isAdmin = false, onClose, onCreated, onSaved, onPasswordReset }: Props) {
  const editing = companyId !== null;
  const [company, setCompany] = useState<AdminCompany | null>(null);
  const [name, setName] = useState("");
  const [legalName, setLegalName] = useState("");
  const [accessEmail, setAccessEmail] = useState("");
  const [managerId, setManagerId] = useState("");
  const [managers, setManagers] = useState<TeamMember[]>([]);
  const [branches, setBranches] = useState<Branch[]>([emptyBranch()]);
  /* Se edita una sucursal a la vez; las demás quedan en una línea. */
  const [openBranch, setOpenBranch] = useState(0);
  const [creditTermDays, setCreditTermDays] = useState<number[] | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  /* Un RUC o correo que ya usa otro cliente: se marca en su sucursal. */
  const [serverError, setServerError] = useState<{ branch: number; field: "ruc" | "email"; message: string } | null>(null);
  /* Las sucursales añadidas después del último envío: no enseñan errores
     hasta el siguiente, sin esconder los del resto. */
  const [fresh, setFresh] = useState<ReadonlySet<number>>(new Set());
  const [resetStep, setResetStep] = useState<"idle" | "confirm" | "pending">("idle");
  const [resetError, setResetError] = useState("");

  useEffect(() => {
    if (!companyId) return;
    let active = true;
    getAdminCompany(companyId).then((data) => { if (!active) return; setCompany(data); setName(data.name); setLegalName(data.legalName); setAccessEmail(data.accessUsername ?? ""); })
      .catch((reason: unknown) => { if (active) setLoadError(reason instanceof Error ? reason.message : "No fue posible consultar la empresa"); });
    return () => { active = false; };
  }, [companyId]);

  useEffect(() => {
    if (editing) return;
    let active = true;
    getCreditTermOptions().then(({ days }) => {
      if (!active || !days?.length) return;
      setCreditTermDays(days);
      const start = days.includes(30) ? 30 : days[0];
      setBranches((current) => current.map((branch) => days.includes(branch.creditDays) ? branch : { ...branch, creditDays: start }));
    }).catch(() => undefined);
    if (isAdmin) getTeam({ role: "GESTOR", status: "ACTIVE" }).then((team) => { if (active) setManagers(team); }).catch(() => undefined);
    return () => { active = false; };
  }, [editing, isAdmin]);

  const nameError = name.trim().length < 2 ? "Escribe el nombre de la empresa." : "";
  const legalNameError = legalName.trim().length < 2 ? "Escribe la razón social, como aparece en el RUC." : "";
  const emailError = validateTeamEmail(accessEmail);
  const allBranchErrors = branches.map(branchErrors);

  function updateBranch(index: number, changes: Partial<Branch>) {
    setError("");
    if (serverError?.branch === index && serverError.field in changes) setServerError(null);
    setBranches((current) => current.map((branch, position) => position === index ? { ...branch, ...changes } : branch));
  }

  /* La nueva copia de la anterior lo que suelen compartir: RUC, correo de
     facturas, cuenta y plataformas. El nombre es lo que la distingue. */
  function addBranch() {
    const at = branches[openBranch] ? openBranch : branches.length - 1;
    const previous = branches[at];
    /* Incompleta: enseña sus errores, también si era nueva. */
    if (Object.keys(branchErrors(previous)).length) {
      setSubmitted(true);
      setFresh((current) => { const next = new Set(current); next.delete(at); return next; });
      return;
    }
    setBranches((current) => [...current, { ...previous, name: "" }]);
    setOpenBranch(branches.length);
    setFresh((current) => new Set(current).add(branches.length));
  }

  function removeBranch(index: number) {
    /* Los índices de detrás bajan uno: el error y las nuevas los siguen. */
    const shift = (position: number) => position > index ? position - 1 : position;
    setServerError((current) => !current || current.branch === index ? null : { ...current, branch: shift(current.branch) });
    setFresh((current) => new Set([...current].filter((position) => position !== index).map(shift)));
    setBranches((current) => current.filter((_, position) => position !== index));
    setOpenBranch((current) => Math.max(0, current > index ? current - 1 : current === index ? Math.min(index, branches.length - 2) : current));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitted(true);
    setFresh(new Set());
    const invalidBranch = editing ? -1 : allBranchErrors.findIndex((errors) => Object.keys(errors).length > 0);
    if (nameError || legalNameError || emailError || invalidBranch >= 0) {
      if (invalidBranch >= 0) setOpenBranch(invalidBranch);
      const element = event.currentTarget;
      requestAnimationFrame(() => (element.querySelector("[aria-invalid='true']") as HTMLElement | null)?.focus());
      return;
    }
    setPending(true); setError("");
    try {
      if (companyId) {
        const changes = { ...(name.trim() !== company?.name && { name: name.trim() }), ...(legalName.trim() !== company?.legalName && { legalName: legalName.trim() }), ...(accessEmail.trim().toLowerCase() !== company?.accessUsername && { accessEmail: accessEmail.trim() }) };
        onSaved?.(Object.keys(changes).length ? await updateAdminCompany(companyId, changes) : company!);
      } else {
        onCreated?.(await createAdminCompany({
          name: name.trim(),
          legalName: legalName.trim(),
          accessEmail: accessEmail.trim(),
          managerId: isAdmin ? managerId || null : undefined,
          branches: branches.map((branch) => ({
            name: branch.name.trim(), email: branch.email.trim(), ruc: normalizeRuc(branch.ruc), address: "", phone: "",
            accountType: branch.accountType, platforms: branch.platforms,
            creditDays: branch.accountType === "PREPAGO" ? 0 : branch.creditDays,
            creditLimit: branch.accountType === "PREPAGO" ? 0 : Number(branch.creditLimit),
          })),
        }));
      }
      onClose();
    } catch (reason) {
      const where = reason instanceof CompanyRequestError ? reason.details : null;
      if (!editing && typeof where?.branch === "number" && (where.field === "ruc" || where.field === "email") && where.branch < branches.length) {
        setServerError({ branch: where.branch, field: where.field, message: (reason as Error).message });
        setOpenBranch(where.branch);
        requestAnimationFrame(() => (document.querySelector("#company-form-title")?.closest("[role='dialog']")?.querySelector("[aria-invalid='true']") as HTMLElement | null)?.focus());
      } else setError(reason instanceof Error ? reason.message : "No fue posible guardar la empresa");
    } finally { setPending(false); }
  }

  async function resetPassword() {
    if (!companyId) return;
    setResetStep("pending"); setResetError("");
    try { onPasswordReset?.(await resetAdminCompanyPassword(companyId)); }
    catch (reason) { setResetError(reason instanceof Error ? reason.message : "No fue posible restablecer la contraseña"); setResetStep("confirm"); }
  }

  const count = editing ? company?.branches.length ?? 0 : branches.length;
  /* Un gestor con solo algunas sucursales la ve, pero no la cambia. */
  const locked = editing && company !== null && !company.manageable;
  const errorsOf = (index: number) => ({ ...(submitted && !fresh.has(index) ? allBranchErrors[index] : {}), ...(serverError?.branch === index && { [serverError.field]: serverError.message }) });
  const accessChanged = editing && company && accessEmail.trim().toLowerCase() !== company.accessUsername;

  return (
    <ModalShell open labelledBy="company-form-title" className={clientStyles.modal} onClose={onClose}>
      <FormHeader titleId="company-form-title" Icon={Building2} eyebrow="empresa" title={editing ? company?.name ?? "Empresa" : "Nueva empresa"} subtitle={editing ? "Editar nombre, razón social y acceso" : "Para un cliente con varias sucursales y una sola persona que entra a todas"} />

      {loadError ? <FormError message={loadError} /> : (
        <form className={`${form.form} ${styles.layout}`} onSubmit={submit} noValidate>
          <Section title="Empresa">
            {locked && <p className={form.sectionNote} role="note">Tiene sucursales de otra cartera: solo un admin puede cambiar su nombre, su correo de acceso o su contraseña.</p>}
            <div className={form.grid}>
              <Field label="Nombre de la empresa" Icon={Building2} error={submitted ? nameError : undefined}>
                {({ id, describedBy, invalid }) => <TextInput id={id} value={name} readOnly={locked} onChange={(event) => { setName(event.target.value); setError(""); }} maxLength={80} autoComplete="organization" placeholder="Ej. Bogati" aria-invalid={invalid} aria-describedby={describedBy} />}
              </Field>
              {/* Las sucursales comparten el RUC de la empresa, y la factura va a
                  nombre del dueño de ese RUC, no del local. */}
              <Field label="Razón social" Icon={FileText} error={submitted ? legalNameError : undefined} hint="A este nombre salen las facturas de todas sus sucursales">
                {({ id, describedBy, invalid }) => <TextInput id={id} value={legalName} readOnly={locked} onChange={(event) => { setLegalName(event.target.value); setError(""); }} maxLength={300} placeholder="Ej. Comercial Bogati S.A." aria-invalid={invalid} aria-describedby={describedBy} />}
              </Field>
              <Field label="Correo de acceso" Icon={Mail} error={submitted ? emailError : undefined} hint={accessChanged ? "Se cerrarán las sesiones abiertas: entrará con el correo nuevo y su misma contraseña" : count > 1 ? `Con este correo se entra a las ${count} sucursales` : "Con este correo se entra a todas sus sucursales"}>
                {({ id, describedBy, invalid }) => <TextInput id={id} type="email" value={accessEmail} readOnly={locked} onChange={(event) => { setAccessEmail(event.target.value); setError(""); }} autoComplete="email" placeholder="dueno@empresa.ec" aria-invalid={invalid} aria-describedby={describedBy} />}
              </Field>
              {!editing && isAdmin && (
                <Field label="Gestor responsable" Icon={UserCog} hint="De todas las sucursales; luego puedes cambiarlo en cada una">
                  {({ id, describedBy }) => <><Select id={id} value={managerId} onChange={(event) => setManagerId(event.target.value)} aria-describedby={describedBy}><option value="">Sin asignar</option>{managers.map((manager) => <option key={manager.id} value={manager.id}>{manager.username}</option>)}</Select><SelectChevron /></>}
                </Field>
              )}
            </div>
          </Section>

          {!editing && (
            <Section title={`Sucursales · ${branches.length}`}>
              {branches.map((branch, index) => index === openBranch
                ? <BranchEditor key={index} index={index} companyName={name} branch={branch} errors={errorsOf(index)} copied={index > 0} canRemove={branches.length > 1} creditTermDays={creditTermDays} onChange={(changes) => updateBranch(index, changes)} onRemove={() => removeBranch(index)} />
                : <BranchSummary key={index} index={index} branch={branch} invalid={Object.keys(errorsOf(index)).length > 0} canRemove={branches.length > 1} onOpen={() => setOpenBranch(index)} onRemove={() => removeBranch(index)} />)}
              {branches.length < MAX_BRANCHES
                ? <button type="button" className={styles.addBranch} onClick={addBranch}><PlusCircle size={17} aria-hidden="true" />añadir otra sucursal</button>
                : <p className={form.sectionNote}>Hasta {MAX_BRANCHES} a la vez. Añade el resto después desde la empresa.</p>}
            </Section>
          )}

          {editing && company && !locked && (
            <Section title="Acceso al portal">
              {resetStep === "idle"
                ? <div className={clientStyles.accessRow}><p><KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />Genera una contraseña temporal nueva.</p><Button variant="secondary" onClick={() => setResetStep("confirm")}>Restablecer contraseña</Button></div>
                : <div className={clientStyles.resetConfirm}>
                    <p>La contraseña actual de <strong>{company.name}</strong> dejará de servir y se cerrarán sus sesiones en {count === 1 ? "su sucursal" : `las ${count} sucursales`}. Los cambios sin guardar de este formulario se descartan.</p>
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
            {!editing && <p><KeyRound size={16} strokeWidth={1.75} aria-hidden="true" />Se generará una contraseña temporal para el correo de acceso. La verás una sola vez.</p>}
            <div>
              <Button variant="ghost" onClick={onClose}>Cancelar</Button>
              {!locked && <Button variant="elevated" size="cta" type="submit" disabled={pending || (editing && !company)}>{pending ? "Guardando…" : editing ? "Guardar cambios" : "Crear empresa"}</Button>}
            </div>
          </footer>
        </form>
      )}
    </ModalShell>
  );
}

function BranchSummary({ index, branch, invalid, canRemove, onOpen, onRemove }: { index: number; branch: Branch; invalid: boolean; canRemove: boolean; onOpen: () => void; onRemove: () => void }) {
  const label = branch.name.trim() || `sucursal ${index + 1}`;
  const platforms = branch.platforms.map((platform) => platformOptions.find((option) => option.value === platform)?.label).join(", ") || "sin plataformas";
  return (
    <div className={styles.branch} data-collapsed data-invalid={invalid || undefined}>
      <div className={styles.branchHead}>
        <span className={styles.number}>{index + 1}</span>
        <span className={styles.branchTitle}><strong>{branch.name.trim() || `Sucursal ${index + 1}`}</strong><small>{invalid ? "Le faltan datos" : `RUC ${normalizeRuc(branch.ruc)} · ${branch.accountType === "POSTPAGO" ? "pospago" : "prepago"} · ${platforms}`}</small></span>
        <Button variant="ghost" size="compact" onClick={onOpen} aria-label={`Editar ${label}`}>editar</Button>
        {canRemove && <Button variant="ghost" size="compact" onClick={onRemove} aria-label={`Quitar ${label}`}>quitar</Button>}
      </div>
    </div>
  );
}

/* Ejemplo de nombre con el de la empresa: «Ej. Bogati Sur» en la segunda. */
const exampleAreas = ["Norte", "Sur", "Centro", "Matriz"];

function BranchEditor({ index, companyName, branch, errors, copied, canRemove, creditTermDays, onChange, onRemove }: { index: number; companyName: string; branch: Branch; errors: Partial<Record<ClientProfileField, string>>; copied: boolean; canRemove: boolean; creditTermDays: number[] | null; onChange: (changes: Partial<Branch>) => void; onRemove: () => void }) {
  const kind = rucKind(branch.ruc);
  return (
    <div className={styles.branch}>
      <div className={styles.branchHead}>
        <span className={styles.number}>{index + 1}</span>
        <span className={styles.branchTitle}><strong>{index === 0 ? "Primera sucursal" : `Sucursal ${index + 1}`}</strong>{copied && <small>RUC, correo, cuenta y plataformas copiados de la anterior: cámbialos si hace falta</small>}</span>
        {canRemove && <Button variant="ghost" size="compact" onClick={onRemove} aria-label={`Quitar ${branch.name.trim() || `sucursal ${index + 1}`}`}>quitar</Button>}
      </div>
      <div className={styles.fields}>
        <Field label="Nombre de la sucursal" Icon={UserRound} error={errors.name}>
          {({ id, describedBy, invalid }) => <TextInput id={id} value={branch.name} onChange={(event) => onChange({ name: event.target.value })} maxLength={80} placeholder={`Ej. ${companyName.trim() || "Bogati"} ${exampleAreas[index % exampleAreas.length]}`} aria-invalid={invalid} aria-describedby={describedBy} />}
        </Field>
        <Field label="RUC" Icon={IdCard} error={errors.ruc} hint={kind ? <span className={fieldStyles.valid}><BadgeCheck size={14} aria-hidden="true" />RUC válido · {kind}</span> : `${normalizeRuc(branch.ruc).length}/13 dígitos`}>
          {({ id, describedBy, invalid }) => <TextInput id={id} className={fieldStyles.mono} value={branch.ruc} onChange={(event) => onChange({ ruc: event.target.value })} inputMode="numeric" autoComplete="off" maxLength={17} placeholder="1790011674001" aria-invalid={invalid} aria-describedby={describedBy} />}
        </Field>
        <Field label="Correo para facturas" Icon={Mail} error={errors.email}>
          {({ id, describedBy, invalid }) => <TextInput id={id} type="email" value={branch.email} onChange={(event) => onChange({ email: event.target.value })} autoComplete="off" placeholder="facturacion@empresa.ec" aria-invalid={invalid} aria-describedby={describedBy} />}
        </Field>
      </div>
      <ChoiceGroup label={`Tipo de cuenta de la sucursal ${index + 1}`}>
        <ChoiceCard name={`accountType-${index}`} value="PREPAGO" checked={branch.accountType === "PREPAGO"} onChange={() => onChange({ accountType: "PREPAGO" })} Icon={Wallet} title="Prepago" detail="Paga antes de cada recarga" />
        <ChoiceCard name={`accountType-${index}`} value="POSTPAGO" checked={branch.accountType === "POSTPAGO"} onChange={() => onChange({ accountType: "POSTPAGO" })} Icon={CalendarClock} title="Pospago" detail="Recarga ahora, paga a crédito" />
      </ChoiceGroup>
      {branch.accountType === "POSTPAGO" && (
        <div className={clientStyles.credit}>
          <Field label="Línea de crédito" Icon={Wallet} error={errors.creditLimit}>
            {({ id, describedBy, invalid }) => <><TextInput id={id} type="number" min="0.01" step="0.01" inputMode="decimal" value={branch.creditLimit} onChange={(event) => onChange({ creditLimit: event.target.value })} placeholder="1000.00" aria-invalid={invalid} aria-describedby={describedBy} /><span className={clientStyles.suffix}>USD</span></>}
          </Field>
          <Field label="Días de crédito" Icon={CalendarClock} error={errors.creditDays}>
            {({ id, describedBy, invalid }) => creditTermDays
              ? <><Select id={id} value={branch.creditDays} onChange={(event) => onChange({ creditDays: Number(event.target.value) })} aria-invalid={invalid} aria-describedby={describedBy}>{creditTermDays.map((days) => <option key={days} value={days}>{days} días</option>)}</Select><SelectChevron /></>
              : <><TextInput id={id} type="number" min={1} max={365} value={branch.creditDays} onChange={(event) => onChange({ creditDays: Number(event.target.value) })} aria-invalid={invalid} aria-describedby={describedBy} /><span className={clientStyles.suffix}>días</span></>}
          </Field>
        </div>
      )}
      <div className={clientStyles.platforms} role="group" aria-label={`Plataformas de la sucursal ${index + 1}`}>
        {platformOptions.map(({ value, label, logo, width, height }) => (
          <ChoiceCard key={value} type="checkbox" className={clientStyles.platform} platform={value.toLowerCase()} checked={branch.platforms.includes(value)} onChange={() => onChange({ platforms: branch.platforms.includes(value) ? branch.platforms.filter((item) => item !== value) : [...branch.platforms, value] })} leading={<span className={clientStyles.platformLogo} aria-hidden="true"><Image src={logo} alt="" width={width} height={height} /></span>} title={label} />
        ))}
      </div>
    </div>
  );
}
