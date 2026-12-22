import { MetaAccountRow, MetaCatalogRepository, MetaCatalogSummary } from "../ports/meta-catalog.repository";

/* GET /integrations/meta/accounts: el catálogo central, solo para ADMIN. Nunca
   se expone al portal del cliente (ARD-002 §14). */
export class ListMetaAccounts {
  constructor(private readonly catalog: MetaCatalogRepository) {}

  async execute(): Promise<{ accounts: MetaAccountRow[]; summary: MetaCatalogSummary }> {
    const [accounts, summary] = await Promise.all([this.catalog.listAccounts(), this.catalog.summary()]);
    return { accounts, summary };
  }
}
