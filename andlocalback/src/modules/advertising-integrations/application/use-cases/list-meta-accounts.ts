import { BindablePauta, MetaAccountRow, MetaCatalogRepository, MetaCatalogSummary } from "../ports/meta-catalog.repository";

/* GET /integrations/meta/accounts: el catálogo central, con las pautas a las
   que se puede vincular, solo para ADMIN. Nunca se expone al portal del
   cliente (ARD-002 §14). */
export class ListMetaAccounts {
  constructor(private readonly catalog: MetaCatalogRepository) {}

  async execute(): Promise<{ accounts: MetaAccountRow[]; summary: MetaCatalogSummary; bindablePautas: BindablePauta[] }> {
    const [accounts, summary, bindablePautas] = await Promise.all([this.catalog.listAccounts(), this.catalog.summary(), this.catalog.listBindablePautas()]);
    return { accounts, summary, bindablePautas };
  }
}
