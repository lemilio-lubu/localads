"use client";

import { Building2, CalendarClock, Layers, Pencil, PlusCircle, Power, UserMinus, Wallet } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import PlatformPill from "../../components/atoms/platform-pill";
import SegmentedFilter, { type SegmentOption } from "../../components/molecules/segmented-filter";
import ToggleChip from "../../components/atoms/toggle-chip";
import CredentialsModal from "../../components/organisms/credentials-modal";
import { deactivateAdminClient, getAdminClients, updateAdminClient, type AdminAccountType, type AdminClient, type AdminPlatform } from "../../lib/admin-clients-api";
import MetricCard from "../../components/molecules/metric-card";
import ClientDetailModal from "../../features/clients/client-detail-modal";
import ClientFormModal, { type BranchTarget } from "../../features/clients/client-form-modal";
import CompanyFormModal from "../../features/clients/company-form-modal";
import ConvertCompanyModal from "../../features/clients/convert-company-modal";
import { getAdminCompany } from "../../lib/admin-companies-api";
import { usePlatformUpdates } from "../../lib/use-platform-updates";
import { getCurrentUser } from "../../lib/auth-api";
import { daysUntil, formatAmount, remainingLabel } from "../../lib/format";
import styles from "./clients-dashboard.module.css";
import SearchField from "../../components/molecules/search-field";
import LoadError from "../../components/molecules/load-error";
import TextButton from "../../components/atoms/text-button";
import EmptyAction from "../../components/atoms/empty-action";
import ToolbarButton from "../../components/atoms/toolbar-button";
import RowActionButton from "../../components/atoms/row-action-button";
import RowOpener from "../../components/atoms/row-opener";
import RowActions from "../../components/molecules/row-actions";
import { matchesSearch } from "../../lib/text-search";

/* Los iconos son de lucide y no SVG de marca a propósito: pintan con
   `currentColor`, así que se vuelven blancos al activarse el segmento. Un
   asset de color fijo no podría. Pospago paga después (calendario), prepago
   paga por adelantado (billetera). */
const accountTypeSegments: SegmentOption<AdminAccountType | null>[] = [
  { value: null, label: "todos", Icon: Layers, tone: "neutral" },
  { value: "POSTPAGO", label: "pospago", Icon: CalendarClock, tone: "teal" },
  { value: "PREPAGO", label: "prepago", Icon: Wallet, tone: "brand" },
];

/* Orden de la lista: activos primero y luego inactivos, cada grupo del más
   nuevo al más antiguo. Un cliente recién creado aparece arriba del todo, a la
   vista de quien lo acaba de crear. `createdAt` es ISO 8601 en UTC, así que se
   compara como texto. */
function compareClients(a: AdminClient, b: AdminClient) {
  return Number(a.status !== "ACTIVE") - Number(b.status !== "ACTIVE") || b.createdAt.localeCompare(a.createdAt);
}

/* Lo que pinta la lista: un cliente suelto, o una empresa con las
   sucursales que pasan los filtros. La empresa ocupa el sitio de su
   primera sucursal en el orden de la lista. */
/* Cuántas sucursales se ven. Un gestor puede tener solo algunas de una
   empresa: lo dice («1 de 2 en tu cartera») para que no crea que la empresa
   acaba ahí. Con filtros, el número es el de las que los cumplen. */
function companyCount(shown: number, total: number, filtered: boolean) {
  const noun = (count: number) => count === 1 ? "sucursal" : "sucursales";
  if (filtered) return `empresa · ${shown} ${noun(shown)} con estos filtros`;
  if (shown < total) return `empresa · ${shown} de ${total} ${noun(total)} en tu cartera`;
  return `empresa · ${shown} ${noun(shown)}`;
}

type ListEntry = { kind: "client"; client: AdminClient } | { kind: "company"; id: string; name: string; total: number; branches: AdminClient[] };

function groupByCompany(clients: AdminClient[]): ListEntry[] {
  const entries: ListEntry[] = [];
  const companies = new Map<string, Extract<ListEntry, { kind: "company" }>>();
  for (const client of clients) {
    if (!client.company) { entries.push({ kind: "client", client }); continue; }
    const existing = companies.get(client.company.id);
    if (existing) { existing.branches.push(client); continue; }
    const entry = { kind: "company" as const, id: client.company.id, name: client.company.name, total: client.company.branches, branches: [client] };
    companies.set(client.company.id, entry);
    entries.push(entry);
  }
  /* Dentro de la empresa, en el orden en que se abrieron, como en la ficha:
     la primera sucursal arriba. Las de baja siguen yendo al final. */
  for (const entry of entries) {
    if (entry.kind === "company") entry.branches.sort((a, b) => Number(a.status !== "ACTIVE") - Number(b.status !== "ACTIVE") || a.createdAt.localeCompare(b.createdAt));
  }
  return entries;
}

export default function ClientsDashboard() {
  const revision = usePlatformUpdates();
  const [clients, setClients] = useState<AdminClient[]>([]);
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<AdminPlatform | null>(null);
  const [accountType, setAccountType] = useState<AdminAccountType | null>(null);
  const [editing, setEditing] = useState<AdminClient | null>(null);
  const [selectedClient, setSelectedClient] = useState<AdminClient | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  /* Empresa: null cerrado, "new" alta, o el id de la que se edita. */
  const [companyForm, setCompanyForm] = useState<string | null>(null);
  const [converting, setConverting] = useState<AdminClient | null>(null);
  /* Empresa a la que se añade una sucursal (abre el formulario de cliente). */
  const [branchTarget, setBranchTarget] = useState<BranchTarget | null>(null);
  const [branchTargetLoading, setBranchTargetLoading] = useState<string | null>(null);
  /* El filtro y el selector de gestor solo tienen sentido para el admin: la
     cartera de un gestor es, por definición, toda suya. Se lee en el render y
     no en un efecto porque AdminShell no monta esta pantalla hasta que la
     sesión está resuelta. Es presentación, no control de acceso: quien decide
     qué puede hacer cada rol es el backend. */
  const isAdmin = getCurrentUser()?.role === "ADMIN";
  /* «sin asignar» se resuelve en el servidor: filtrar el array ya cargado
     contaba lo traido, no lo que hay. */
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [issued, setIssued] = useState<{ credentials: { username: string; temporaryPassword: string }; title: string } | null>(null);
  const hasFilters = Boolean(query.trim() || platform || accountType || unassignedOnly);
  function clearFilters() { setQuery(""); setPlatform(null); setAccountType(null); setUnassignedOnly(false); }
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [busyClientId, setBusyClientId] = useState<string | null>(null);
  /* Guardar y consultar fallan por motivos distintos: el error de la fila se
     queda junto a esa fila en vez de mezclarse con el del listado. */
  const [actionError, setActionError] = useState<{ id: string; message: string } | null>(null);

  useEffect(() => {
    let active = true;
    getAdminClients(unassignedOnly ? "unassigned" : undefined).then((data) => { if (active) { setError(""); setClients(data); setSelectedClient((current) => current ? data.find((client) => client.id === current.id) ?? null : null); } })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "No fue posible consultar los clientes"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [revision, reloadToken, unassignedOnly]);

  function retry() { setLoading(true); setError(""); setReloadToken((token) => token + 1); }

  const visibleClients = useMemo(() => {
    return clients.filter((client) => matchesSearch(query, client.name, client.email, client.manager?.username, client.company?.name)
      && (!platform || client.account.platforms.includes(platform))
      && (!accountType || client.account.type === accountType)
     );
  }, [accountType, clients, platform, query]);
  /* Se ordena en pantalla, no en la consulta: al activar o desactivar un
     cliente cambia de grupo en el momento, sin volver a pedir la lista. */
  const orderedClients = useMemo(() => [...visibleClients].sort(compareClients), [visibleClients]);
  const entries = useMemo(() => groupByCompany(orderedClients), [orderedClients]);

  function openCreate() { setEditing(null); setBranchTarget(null); setFormOpen(true); }
  function reload() { setReloadToken((token) => token + 1); }

  /* La sucursal nueva parte de la última de la empresa y nombra a quien ya
     entra: se pide la empresa entera, no solo lo filtrado en la lista. */
  async function openAddBranch(companyId: string) {
    setBranchTargetLoading(companyId); setActionError(null);
    try {
      const company = await getAdminCompany(companyId);
      setEditing(null); setBranchTarget(company); setFormOpen(true);
    } catch (reason) { setActionError({ id: companyId, message: reason instanceof Error ? reason.message : "No fue posible abrir la empresa" }); }
    finally { setBranchTargetLoading(null); }
  }
  function saveClient(client: AdminClient) {
    setClients((current) => current.some((item) => item.id === client.id)
      ? current.map((item) => item.id === client.id ? client : item)
      : [client, ...current]);
  }

  async function toggleClient(client: AdminClient) {
    setBusyClientId(client.id); setActionError(null);
    try {
      const updated = client.status === "ACTIVE"
        ? await deactivateAdminClient(client.id)
        : await updateAdminClient(client.id, { status: "ACTIVE" });
      saveClient(updated);
    } catch (reason) { setActionError({ id: client.id, message: reason instanceof Error ? reason.message : "No fue posible actualizar el cliente" }); }
    finally { setBusyClientId(null); }
  }

  function renderRow(client: AdminClient, inCompany: boolean) {
    return (
          <article key={client.id} className={`${styles.clientRow} ${client.status === "INACTIVE" ? styles.inactive : ""}`}>
            <RowOpener label={`Ver detalle de ${client.name}`} onClick={() => setSelectedClient(client)} />
            <div className={styles.clientIdentity}><small>{inCompany ? "sucursal" : "clientes"}</small><strong>{client.name}</strong><div>{client.account.platforms.map((item) => <PlatformPill key={item} platform={item.toLowerCase() as "meta" | "google" | "tiktok"} size="compact" />)}</div><span>{client.account.type === "POSTPAGO" ? <><b>pos</b>pago</> : <><b>pre</b>pago</>}</span></div>
            <MetricCard label="recargado" tone="success">{formatAmount(client.totalRecharged)}</MetricCard>
            <MetricCard label="status">{client.status === "ACTIVE" ? "activo" : "inactivo"}</MetricCard>
            <MetricCard label="correo" valueSize="small" truncate>{client.email}</MetricCard>
            <MetricCard label="plazo" valueSize="small" tone={client.nextDueDate && daysUntil(client.nextDueDate) < 0 ? "danger" : "default"}>{client.account.type !== "POSTPAGO" ? "no aplica" : client.nextDueDate ? remainingLabel(daysUntil(client.nextDueDate)) : `${client.account.creditDays} días`}</MetricCard>
            <MetricCard label="gestor" valueSize="small" truncate>{client.manager?.username ?? "sin asignar"}</MetricCard>
            <RowActions className={styles.rowActions}>
              <RowActionButton disabled={busyClientId === client.id} onClick={() => { setEditing(client); setBranchTarget(null); setFormOpen(true); }}><Pencil size={16} aria-hidden="true" />editar</RowActionButton>
              <RowActionButton disabled={busyClientId === client.id} onClick={() => toggleClient(client)}><Power size={16} aria-hidden="true" />{busyClientId === client.id ? "guardando…" : client.status === "ACTIVE" ? "desactivar" : "activar"}</RowActionButton>
            </RowActions>
            {actionError?.id === client.id && <p className={styles.rowNotice} role="alert">{actionError.message}</p>}
          </article>
    );
  }

  return (
    <div className={styles.module}>
      <div className={styles.toolbar}>
        <SearchField value={query} onChange={setQuery} placeholder="Buscar por nombre, correo o empresa" placeholderTone="strong" className={styles.search} />
        <div className={styles.createButtons}>
          <ToolbarButton onClick={openCreate}><PlusCircle size={17} aria-hidden="true" />crear nuevo cliente</ToolbarButton>
          <ToolbarButton onClick={() => setCompanyForm("new")}><Building2 size={17} aria-hidden="true" />crear empresa</ToolbarButton>
        </div>
        <div className={styles.filters}>
          <div className={styles.filterGroup}>
            <span>plataforma</span>
            {(["META", "GOOGLE", "TIKTOK"] as const).map((item) => <ToggleChip key={item} className={styles.platformFilter} indicator="content" pressed={platform === item} onClick={() => setPlatform((current) => current === item ? null : item)}><PlatformPill platform={item.toLowerCase() as "meta" | "google" | "tiktok"} size="filter" active={platform === item} /></ToggleChip>)}
          </div>
          {/* El tipo de cuenta es excluyente, así que se dibuja como una sola pieza
              con «todos» a la vista: antes había que deducir que se volvía a todos
              apagando el filtro que estuviera encendido. */}
          <div className={styles.filterGroup}>
            <span>tipo de cuenta</span>
            <SegmentedFilter label="Tipo de cuenta" options={accountTypeSegments} value={accountType} onChange={setAccountType} />
          </div>
          {/* Interruptor y no segmentado: la pregunta útil del admin es «¿a
              quién le falta gestor?», no repartir todos por responsable. */}
          {isAdmin && <div className={styles.filterGroup}>
            <span>gestor</span>
            <ToggleChip className={styles.managerFilter} pressed={unassignedOnly} onClick={() => setUnassignedOnly((current) => !current)}><UserMinus size={15} aria-hidden="true" />sin asignar</ToggleChip>
          </div>}
        </div>
      </div>


      {!loading && !error && visibleClients.length > 0 && <div className={styles.listMeta}>
        <span>{visibleClients.length} {visibleClients.length === 1 ? "cliente" : "clientes"}{hasFilters && clients.length !== visibleClients.length ? ` de ${clients.length}` : ""}</span>
        {hasFilters && <TextButton onClick={clearFilters}>limpiar filtros</TextButton>}
      </div>}

      <div className={styles.clientList} aria-live="polite" aria-busy={loading}>
        {entries.map((entry) => entry.kind === "client" ? renderRow(entry.client, false) : (
          <section key={entry.id} className={styles.company} aria-label={`Empresa ${entry.name}`}>
            <header className={styles.companyHead}>
              <div><small>{companyCount(entry.branches.length, entry.total, hasFilters)}</small><h3>{entry.name}</h3></div>
              <div className={styles.companyActions}>
                <RowActionButton disabled={branchTargetLoading === entry.id} onClick={() => void openAddBranch(entry.id)}><PlusCircle size={16} aria-hidden="true" />{branchTargetLoading === entry.id ? "abriendo…" : "añadir sucursal"}</RowActionButton>
                <RowActionButton onClick={() => setCompanyForm(entry.id)}><Pencil size={16} aria-hidden="true" />editar empresa</RowActionButton>
              </div>
              {actionError?.id === entry.id && <p className={styles.rowNotice} role="alert">{actionError.message}</p>}
            </header>
            {entry.branches.map((client) => renderRow(client, true))}
          </section>
        ))}
        {loading && <><div className={`${styles.clientRow} ${styles.skeleton}`} aria-hidden="true" /><div className={`${styles.clientRow} ${styles.skeleton}`} aria-hidden="true" /></>}
        {!loading && error && <LoadError title="No se pudo cargar la lista de clientes" message={error} frame="card" text="neutral-title" onRetry={retry} />}
        {!loading && !error && !visibleClients.length && (
          clients.length === 0
            ? <div className={styles.message}><p><strong>Todavía no hay clientes</strong></p><p>Crea el primero para empezar a registrar recargas.</p></div>
            : <div className={styles.message}>
                <p><strong>Ningún cliente coincide con estos filtros</strong></p>
                <p>Hay {clients.length} {clients.length === 1 ? "cliente registrado" : "clientes registrados"}.</p>
                <EmptyAction onClick={clearFilters}>limpiar filtros</EmptyAction>
              </div>
        )}
      </div>

      {formOpen && <ClientFormModal client={editing} company={branchTarget} onEditCompany={(companyId) => { setFormOpen(false); setCompanyForm(companyId); }} onConvert={(client) => { setFormOpen(false); setConverting(client); }} open isAdmin={isAdmin} onClose={() => setFormOpen(false)} onSaved={saveClient} onCreated={(client) => setIssued({ credentials: client.credentials, title: `acceso de ${client.name}` })} onPasswordReset={(client) => { setFormOpen(false); setIssued({ credentials: client.credentials, title: `nueva contraseña de ${client.name}` }); }} />}
      {companyForm !== null && <CompanyFormModal companyId={companyForm === "new" ? null : companyForm} isAdmin={isAdmin} onClose={() => setCompanyForm(null)}
        onCreated={(company) => { reload(); setIssued({ credentials: company.credentials, title: `acceso de ${company.name}` }); }}
        onSaved={reload}
        onPasswordReset={(company) => { setCompanyForm(null); setIssued({ credentials: company.credentials, title: `nueva contraseña de ${company.name}` }); }} />}
      {converting && <ConvertCompanyModal client={converting} onClose={() => setConverting(null)} onConverted={reload} />}
      <CredentialsModal credentials={issued?.credentials ?? null} title={issued?.title ?? ""} onClose={() => setIssued(null)} />
      <ClientDetailModal key={selectedClient?.company?.id ?? selectedClient?.id ?? "closed"} client={selectedClient} branches={selectedClient?.company ? clients.filter((client) => client.company?.id === selectedClient.company?.id).sort((x, y) => x.createdAt.localeCompare(y.createdAt)) : []} onSelect={setSelectedClient} onClose={() => setSelectedClient(null)} />
    </div>
  );
}
