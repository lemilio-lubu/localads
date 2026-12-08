"use client";

import AccountShell from "./account-shell";
import PaymentAccountPanel from "./features/payments/payment-account-panel";
import type { AccountType } from "./design-system/types";
import styles from "./payment-dashboard.module.css";
import { useBranch } from "./lib/branch-selection";
import BranchChooser from "./features/branches/branch-chooser";

/* Los datos de pago siempre a mano, no solo en el momento de recargar: el
   cliente que cierra la pestaña, o que paga horas después desde el banco,
   vuelve aquí. La cuenta es la misma para todos; lo que cambia es cuándo se
   paga, y eso lo dice el texto de cada tipo de cuenta. */
export default function PaymentDashboard({ accountType }: { accountType: AccountType }) {
  return <AccountShell accountType={accountType} activePage="payment"><PaymentContent accountType={accountType} /></AccountShell>;
}

/* La referencia del concepto es de cada sucursal: con «Todas» se pregunta
   primero cuál va a pagar. */
function PaymentContent({ accountType }: { accountType: AccountType }) {
  const { branch, branches, select } = useBranch();
  const prepaid = accountType === "prepago";
  if (!branch) return <BranchChooser title="cómo pagar" question="¿Qué sucursal vas a pagar?" branches={branches} onChoose={select} detail={() => "cada sucursal tiene su propia referencia de pago"} />;
  return (
      <section className={styles.page} aria-labelledby="payment-heading">
        <div className={styles.intro}>
          <h1 id="payment-heading">cómo pagar</h1>
          <p>
            {prepaid
              ? "Transfiere el total de tu recarga a esta cuenta y adjunta el comprobante al pedirla. Ponemos tu referencia en el concepto para reconocer tu pago."
              : "Paga cada recarga antes de su vencimiento transfiriendo a esta cuenta. Sube el comprobante desde el detalle de la recarga, en tus facturas."}
          </p>
        </div>
        <PaymentAccountPanel detailed clientId={branch.clientId} />
      </section>
  );
}
