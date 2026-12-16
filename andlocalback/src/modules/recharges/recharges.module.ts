import { Module } from "@nestjs/common";
import {
  MULTI_RECHARGE_PERSISTENCE,
  MultiRechargePersistencePort,
} from "./application/ports/multi-recharge.ports";
import {
  ID_GENERATOR, IdGenerator, PAYMENT_CODE_GENERATOR, PaymentCodeGenerator, OCR_PROCESSOR, OcrProcessor, RECEIPT_PROCESSOR, ReceiptProcessor,
} from "./application/ports/recharge.ports";
import { RequestPrepaidTransaction } from "./application/use-cases/request-prepaid-transaction";
import { TransactionReceiptOcrDispatcher } from "./application/services/transaction-receipt-ocr-dispatcher";
import { OverduePaymentsRunner } from "./application/services/overdue-payments-runner";
import { InvoiceAuthorizationRunner } from "./application/services/invoice-authorization-runner";
import { ReceiptOcrRecoveryRunner } from "./application/services/receipt-ocr-recovery-runner";
import { RecoverUnreadReceipts } from "./application/use-cases/recover-unread-receipts";
import { AuthorizeInvoice } from "./application/use-cases/authorize-invoice";
import { AuthorizePendingInvoices } from "./application/use-cases/authorize-pending-invoices";
import { GetInvoiceDocument } from "./application/use-cases/get-invoice-document";
import { DownloadPaymentDocuments } from "./application/use-cases/download-payment-documents";
import { ARCHIVE_WRITER, ArchiveWriter, PAYMENT_DOCUMENTS_PERSISTENCE, PAYMENT_SUMMARY_RENDERER, PaymentDocumentsPort, PaymentSummaryRenderer } from "./application/ports/payment-documents.ports";
import { PrismaPaymentDocumentsRepository } from "./infrastructure/persistence/prisma-payment-documents.repository";
import { StoredZipWriter } from "./infrastructure/services/zip-writer";
import { PaymentSummaryPdf } from "./infrastructure/services/payment-summary-pdf";
import { AdminPaymentDocumentsController, ClientPaymentDocumentsController } from "./presentation/payment-documents.controller";
import { ListUnauthorizedInvoices } from "./application/use-cases/list-unauthorized-invoices";
import { RetryInvoiceAuthorization } from "./application/use-cases/retry-invoice-authorization";
import { AdminInvoicesController } from "./presentation/admin-invoices.controller";
import {
  INVOICE_AUTHORIZATION_PERSISTENCE,
  INVOICE_ISSUER,
  InvoiceAuthorizationPersistencePort,
  InvoiceIssuer,
} from "./application/ports/invoice-issuer.ports";
import { PrismaInvoiceAuthorizationRepository } from "./infrastructure/persistence/prisma-invoice-authorization.repository";
import { DisabledInvoiceIssuer, SimulatedInvoiceIssuer } from "./infrastructure/services/simulated-invoice-issuer";
import { MigoApiClient } from "./infrastructure/services/migo/migo-api.client";
import { migoConfigurationFromEnv } from "./infrastructure/services/migo/migo-config";
import { MigoInvoiceIssuer } from "./infrastructure/services/migo/migo-invoice-issuer";
import { InvoiceDocumentsController } from "./presentation/invoice-documents.controller";
import { MarkOverduePayments } from "./application/use-cases/mark-overdue-payments";
import { RequestPostpaidTransaction } from "./application/use-cases/request-postpaid-transaction";
import {
  POSTPAID_TRANSACTION_PERSISTENCE,
  PostpaidTransactionPersistencePort,
} from "./application/ports/postpaid-transaction.ports";
import { ApproveTransactionVerification } from "./application/use-cases/approve-transaction-verification";
import { ProcessTransactionReceiptOcr } from "./application/use-cases/process-transaction-receipt-ocr";
import { RejectTransactionVerification } from "./application/use-cases/reject-transaction-verification";
import { UploadPaymentReceipt } from "./application/use-cases/upload-payment-receipt";
import { StartTransactionRecharge } from "./application/use-cases/start-transaction-recharge";
import { CompleteTransactionDetail } from "./application/use-cases/complete-transaction-detail";
import { CompleteTransaction } from "./application/use-cases/complete-transaction";
import { ApproveCampaignActivation } from "./application/use-cases/approve-campaign-activation";
import { ListClientCampaignActivations } from "./application/use-cases/list-client-campaign-activations";
import { ListPendingCampaignActivations } from "./application/use-cases/list-pending-campaign-activations";
import { RejectCampaignActivation } from "./application/use-cases/reject-campaign-activation";
import { RequestCampaignActivation } from "./application/use-cases/request-campaign-activation";
import { StartCampaignActivationReview } from "./application/use-cases/start-campaign-activation-review";
import { GetAdminTransactionDetail } from "./application/use-cases/get-admin-transaction-detail";
import { GetMyPautas } from "./application/use-cases/get-my-pautas";
import { GetRechargeContext } from "./application/use-cases/get-recharge-context";
import { GetMyTransactionDetail } from "./application/use-cases/get-my-transaction-detail";
import { GetMyTransactions } from "./application/use-cases/get-my-transactions";
import { GetMyPayments } from "./application/use-cases/get-my-payments";
import { GetWalletOverview } from "./application/use-cases/get-wallet-overview";
import { GetMyPayablePayments } from "./application/use-cases/get-my-payable-payments";
import { ListAdminTransactions } from "./application/use-cases/list-admin-transactions";
import { ListVerifications } from "./application/use-cases/list-verifications";
import { PHASE7_QUERY_PORT, Phase7QueryPort } from "./application/ports/phase7-query.ports";
import {
  CAMPAIGN_ACTIVATION_PERSISTENCE,
  CampaignActivationPersistencePort,
} from "./application/ports/campaign-activation.ports";
import {
  TRANSACTION_EXECUTION_PERSISTENCE,
  TransactionExecutionPersistencePort,
} from "./application/ports/transaction-execution.ports";
import {
  PAYMENT_RECEIPT_PERSISTENCE,
  PaymentReceiptPersistencePort,
  TRANSACTION_RECEIPT_OCR,
  TRANSACTION_VERIFICATION_PERSISTENCE,
  TransactionReceiptOcrPort,
  TransactionVerificationPersistencePort,
  VERIFICATION_REALTIME_PUBLISHER,
  VerificationRealtimePublisher,
} from "./application/ports/transaction-verification.ports";
import { PrismaMultiRechargeRepository } from "./infrastructure/persistence/prisma-multi-recharge.repository";
import { PrismaPostpaidTransactionRepository } from "./infrastructure/persistence/prisma-postpaid-transaction.repository";
import { PrismaTransactionVerificationRepository } from "./infrastructure/persistence/prisma-transaction-verification.repository";
import { PrismaTransactionExecutionRepository } from "./infrastructure/persistence/prisma-transaction-execution.repository";
import { PrismaCampaignActivationRepository } from "./infrastructure/persistence/prisma-campaign-activation.repository";
import { PrismaPhase7QueryRepository } from "./infrastructure/persistence/prisma-phase7-query.repository";
import { PrismaManagerScopeRepository } from "./infrastructure/persistence/prisma-manager-scope.repository";
import { AssertManagerScope, MANAGER_SCOPE_QUERY, ManagerScopeQueryPort } from "./application/ports/manager-scope.ports";
import { CryptoIdGenerator } from "./infrastructure/services/crypto-id-generator";
import { CryptoPaymentCodeGenerator } from "./infrastructure/services/crypto-payment-code-generator";
import { LocalReceiptProcessor } from "./infrastructure/services/local-receipt-processor";
import { TesseractOcrProcessor } from "./infrastructure/services/tesseract-ocr-processor";
import { LocalTransactionReceiptOcr } from "./infrastructure/services/local-transaction-receipt-ocr";
import { TransactionsController } from "./presentation/transactions.controller";
import { TransactionsGateway } from "./presentation/transactions.gateway";
import { PLATFORM_REALTIME_PUBLISHER, PlatformRealtimePublisher, REALTIME_CLIENT_LOOKUP } from "./application/ports/platform-realtime.ports";
import { TransactionVerificationsController } from "./presentation/transaction-verifications.controller";
import { TransactionExecutionController } from "./presentation/transaction-execution.controller";
import {
  AdminCampaignActivationRequestsController,
  CampaignActivationRequestsController,
} from "./presentation/campaign-activation-requests.controller";
import {
  AdminRechargeQueriesController,
  MyRechargeQueriesController,
} from "./presentation/phase7-query.controller";
import { AuthModule } from "../auth/auth.module";
import { StorageModule } from "../storage/storage.module";
import { RECEIPT_OBJECT_STORAGE, ReceiptObjectStorage } from "../storage/receipt-object-storage";
import { R2ReceiptProcessor } from "./infrastructure/services/r2-receipt-processor";

@Module({
  imports: [AuthModule, StorageModule],
  exports: [TransactionsGateway, INVOICE_ISSUER],
  controllers: [InvoiceDocumentsController, AdminInvoicesController, TransactionsController, TransactionVerificationsController, TransactionExecutionController, CampaignActivationRequestsController, AdminCampaignActivationRequestsController, MyRechargeQueriesController, AdminRechargeQueriesController, ClientPaymentDocumentsController, AdminPaymentDocumentsController],
  providers: [
    PrismaMultiRechargeRepository,
    PrismaPostpaidTransactionRepository,
    PrismaTransactionVerificationRepository,
    PrismaTransactionExecutionRepository,
    PrismaCampaignActivationRepository,
    PrismaPhase7QueryRepository,
    PrismaManagerScopeRepository,
    PrismaPaymentDocumentsRepository,
    { provide: PAYMENT_DOCUMENTS_PERSISTENCE, useExisting: PrismaPaymentDocumentsRepository },
    { provide: ARCHIVE_WRITER, useValue: new StoredZipWriter() },
    { provide: PAYMENT_SUMMARY_RENDERER, useValue: new PaymentSummaryPdf() },
    {
      provide: DownloadPaymentDocuments,
      inject: [PAYMENT_DOCUMENTS_PERSISTENCE, INVOICE_AUTHORIZATION_PERSISTENCE, INVOICE_ISSUER, PAYMENT_SUMMARY_RENDERER, ARCHIVE_WRITER],
      useFactory: (payments: PaymentDocumentsPort, invoices: InvoiceAuthorizationPersistencePort, issuer: InvoiceIssuer, summary: PaymentSummaryRenderer, archive: ArchiveWriter) =>
        new DownloadPaymentDocuments(payments, invoices, issuer, summary, archive),
    },
    TransactionsGateway,
    { provide: PLATFORM_REALTIME_PUBLISHER, useExisting: TransactionsGateway },
    { provide: REALTIME_CLIENT_LOOKUP, useExisting: PrismaManagerScopeRepository },
    TransactionReceiptOcrDispatcher,
    OverduePaymentsRunner,
    InvoiceAuthorizationRunner,
    PrismaInvoiceAuthorizationRepository,
    { provide: INVOICE_AUTHORIZATION_PERSISTENCE, useExisting: PrismaInvoiceAuthorizationRepository },
    /* Quién autoriza las facturas. INVOICE_ISSUER=migo|simulado|desactivado.
       Sin valor: simulado en desarrollo y desactivado en producción, para
       que nunca llegue a un cliente real una factura de prueba. Desactivado,
       las facturas quedan pendientes y se autorizan solas en cuanto se
       configure el emisor real. Con migo, una configuración incompleta
       impide arrancar (ver migo-config.ts). */
    {
      provide: INVOICE_ISSUER,
      useFactory: (): InvoiceIssuer => {
        const configured = process.env.INVOICE_ISSUER ?? (process.env.NODE_ENV === "production" ? "desactivado" : "simulado");
        if (configured === "migo") {
          const migo = migoConfigurationFromEnv();
          return new MigoInvoiceIssuer(new MigoApiClient(migo.client), migo.settings);
        }
        if (configured === "simulado") return new SimulatedInvoiceIssuer();
        if (configured === "desactivado") return new DisabledInvoiceIssuer();
        throw new Error(`INVOICE_ISSUER no reconocido: ${configured}`);
      },
    },
    {
      provide: AuthorizeInvoice,
      inject: [INVOICE_AUTHORIZATION_PERSISTENCE, INVOICE_ISSUER, PLATFORM_REALTIME_PUBLISHER],
      useFactory: (persistence: InvoiceAuthorizationPersistencePort, issuer: InvoiceIssuer, realtime: PlatformRealtimePublisher) =>
        new AuthorizeInvoice(persistence, issuer, undefined, realtime),
    },
    {
      provide: AuthorizePendingInvoices,
      inject: [INVOICE_AUTHORIZATION_PERSISTENCE, INVOICE_ISSUER, AuthorizeInvoice],
      useFactory: (persistence: InvoiceAuthorizationPersistencePort, issuer: InvoiceIssuer, authorize: AuthorizeInvoice) =>
        new AuthorizePendingInvoices(persistence, issuer, authorize),
    },
    {
      provide: RetryInvoiceAuthorization,
      inject: [INVOICE_AUTHORIZATION_PERSISTENCE, AuthorizeInvoice],
      useFactory: (persistence: InvoiceAuthorizationPersistencePort, authorize: AuthorizeInvoice) => new RetryInvoiceAuthorization(persistence, authorize),
    },
    {
      provide: ListUnauthorizedInvoices,
      inject: [INVOICE_AUTHORIZATION_PERSISTENCE],
      useFactory: (persistence: InvoiceAuthorizationPersistencePort) => new ListUnauthorizedInvoices(persistence),
    },
    {
      provide: GetInvoiceDocument,
      inject: [INVOICE_AUTHORIZATION_PERSISTENCE, INVOICE_ISSUER],
      useFactory: (persistence: InvoiceAuthorizationPersistencePort, issuer: InvoiceIssuer) => new GetInvoiceDocument(persistence, issuer),
    },
    { provide: MULTI_RECHARGE_PERSISTENCE, useExisting: PrismaMultiRechargeRepository },
    { provide: POSTPAID_TRANSACTION_PERSISTENCE, useExisting: PrismaPostpaidTransactionRepository },
    { provide: TRANSACTION_VERIFICATION_PERSISTENCE, useExisting: PrismaTransactionVerificationRepository },
    { provide: PAYMENT_RECEIPT_PERSISTENCE, useExisting: PrismaTransactionVerificationRepository },
    { provide: VERIFICATION_REALTIME_PUBLISHER, useExisting: TransactionsGateway },
    { provide: TRANSACTION_EXECUTION_PERSISTENCE, useExisting: PrismaTransactionExecutionRepository },
    { provide: CAMPAIGN_ACTIVATION_PERSISTENCE, useExisting: PrismaCampaignActivationRepository },
    { provide: PHASE7_QUERY_PORT, useExisting: PrismaPhase7QueryRepository },
    { provide: MANAGER_SCOPE_QUERY, useExisting: PrismaManagerScopeRepository },
    {
      provide: AssertManagerScope,
      inject: [MANAGER_SCOPE_QUERY],
      useFactory: (queries: ManagerScopeQueryPort) => new AssertManagerScope(queries),
    },
    {
      provide: RECEIPT_PROCESSOR,
      inject: [RECEIPT_OBJECT_STORAGE],
      useFactory: (storage: ReceiptObjectStorage) => process.env.NODE_ENV === "production" || process.env.R2_BUCKET
        ? new R2ReceiptProcessor(storage)
        : new LocalReceiptProcessor(),
    },
    { provide: OCR_PROCESSOR, useClass: TesseractOcrProcessor },
    {
      provide: TRANSACTION_RECEIPT_OCR,
      inject: [OCR_PROCESSOR, RECEIPT_OBJECT_STORAGE],
      useFactory: (ocr: OcrProcessor, storage: ReceiptObjectStorage) => new LocalTransactionReceiptOcr(ocr, storage),
    },
    { provide: ID_GENERATOR, useClass: CryptoIdGenerator },
    { provide: PAYMENT_CODE_GENERATOR, useClass: CryptoPaymentCodeGenerator },
    {
      provide: RequestPrepaidTransaction,
      inject: [MULTI_RECHARGE_PERSISTENCE, RECEIPT_PROCESSOR, ID_GENERATOR, PAYMENT_CODE_GENERATOR],
      useFactory: (
        persistence: MultiRechargePersistencePort,
        processor: ReceiptProcessor,
        ids: IdGenerator,
        paymentCodes: PaymentCodeGenerator,
      ) => new RequestPrepaidTransaction(persistence, processor, ids, paymentCodes),
    },
    {
      provide: RequestPostpaidTransaction,
      inject: [POSTPAID_TRANSACTION_PERSISTENCE, ID_GENERATOR],
      useFactory: (persistence: PostpaidTransactionPersistencePort, ids: IdGenerator) =>
        new RequestPostpaidTransaction(persistence, ids),
    },
    {
      provide: MarkOverduePayments,
      inject: [POSTPAID_TRANSACTION_PERSISTENCE, PLATFORM_REALTIME_PUBLISHER],
      useFactory: (persistence: PostpaidTransactionPersistencePort, realtime: PlatformRealtimePublisher) =>
        new MarkOverduePayments(persistence, undefined, realtime),
    },
    {
      provide: ProcessTransactionReceiptOcr,
      inject: [TRANSACTION_VERIFICATION_PERSISTENCE, TRANSACTION_RECEIPT_OCR, ID_GENERATOR, VERIFICATION_REALTIME_PUBLISHER],
      useFactory: (
        persistence: TransactionVerificationPersistencePort,
        ocr: TransactionReceiptOcrPort,
        ids: IdGenerator,
        realtime: VerificationRealtimePublisher,
      ) => new ProcessTransactionReceiptOcr(persistence, ocr, ids, undefined, undefined, realtime),
    },
    {
      provide: RecoverUnreadReceipts,
      inject: [TRANSACTION_VERIFICATION_PERSISTENCE, ProcessTransactionReceiptOcr],
      useFactory: (persistence: TransactionVerificationPersistencePort, processReceipt: ProcessTransactionReceiptOcr) =>
        new RecoverUnreadReceipts(persistence, processReceipt),
    },
    {
      provide: ReceiptOcrRecoveryRunner,
      inject: [RecoverUnreadReceipts, TransactionReceiptOcrDispatcher],
      useFactory: (recover: RecoverUnreadReceipts, dispatcher: TransactionReceiptOcrDispatcher) => new ReceiptOcrRecoveryRunner(recover, dispatcher),
    },
    {
      provide: ApproveTransactionVerification,
      inject: [TRANSACTION_VERIFICATION_PERSISTENCE, VERIFICATION_REALTIME_PUBLISHER],
      useFactory: (persistence: TransactionVerificationPersistencePort, realtime: VerificationRealtimePublisher) =>
        new ApproveTransactionVerification(persistence, undefined, realtime),
    },
    {
      provide: RejectTransactionVerification,
      inject: [TRANSACTION_VERIFICATION_PERSISTENCE, VERIFICATION_REALTIME_PUBLISHER],
      useFactory: (persistence: TransactionVerificationPersistencePort, realtime: VerificationRealtimePublisher) =>
        new RejectTransactionVerification(persistence, undefined, realtime),
    },
    {
      provide: UploadPaymentReceipt,
      inject: [PAYMENT_RECEIPT_PERSISTENCE, RECEIPT_PROCESSOR, PAYMENT_CODE_GENERATOR],
      useFactory: (persistence: PaymentReceiptPersistencePort, processor: ReceiptProcessor, paymentCodes: PaymentCodeGenerator) =>
        new UploadPaymentReceipt(persistence, processor, paymentCodes),
    },
    {
      provide: StartTransactionRecharge,
      inject: [TRANSACTION_EXECUTION_PERSISTENCE],
      useFactory: (persistence: TransactionExecutionPersistencePort) =>
        new StartTransactionRecharge(persistence),
    },
    {
      provide: CompleteTransactionDetail,
      inject: [TRANSACTION_EXECUTION_PERSISTENCE],
      useFactory: (persistence: TransactionExecutionPersistencePort) =>
        new CompleteTransactionDetail(persistence),
    },
    {
      provide: CompleteTransaction,
      inject: [TRANSACTION_EXECUTION_PERSISTENCE, ID_GENERATOR],
      useFactory: (persistence: TransactionExecutionPersistencePort, ids: IdGenerator) =>
        new CompleteTransaction(persistence, ids),
    },
    {
      provide: RequestCampaignActivation,
      inject: [CAMPAIGN_ACTIVATION_PERSISTENCE, ID_GENERATOR],
      useFactory: (persistence: CampaignActivationPersistencePort, ids: IdGenerator) =>
        new RequestCampaignActivation(persistence, ids),
    },
    {
      provide: ListClientCampaignActivations,
      inject: [CAMPAIGN_ACTIVATION_PERSISTENCE],
      useFactory: (persistence: CampaignActivationPersistencePort) =>
        new ListClientCampaignActivations(persistence),
    },
    {
      provide: ListPendingCampaignActivations,
      inject: [CAMPAIGN_ACTIVATION_PERSISTENCE],
      useFactory: (persistence: CampaignActivationPersistencePort) =>
        new ListPendingCampaignActivations(persistence),
    },
    {
      provide: StartCampaignActivationReview,
      inject: [CAMPAIGN_ACTIVATION_PERSISTENCE],
      useFactory: (persistence: CampaignActivationPersistencePort) =>
        new StartCampaignActivationReview(persistence),
    },
    {
      provide: ApproveCampaignActivation,
      inject: [CAMPAIGN_ACTIVATION_PERSISTENCE, ID_GENERATOR],
      useFactory: (persistence: CampaignActivationPersistencePort, ids: IdGenerator) =>
        new ApproveCampaignActivation(persistence, ids),
    },
    {
      provide: RejectCampaignActivation,
      inject: [CAMPAIGN_ACTIVATION_PERSISTENCE],
      useFactory: (persistence: CampaignActivationPersistencePort) =>
        new RejectCampaignActivation(persistence),
    },
    ...[
      GetMyPautas,
      GetRechargeContext,
      GetWalletOverview,
      GetMyPayablePayments,
      GetMyTransactions,
      GetMyPayments,
      GetMyTransactionDetail,
      ListAdminTransactions,
      GetAdminTransactionDetail,
      ListVerifications,
    ].map((provide) => ({
      provide,
      inject: [PHASE7_QUERY_PORT],
      useFactory: (queries: Phase7QueryPort) => new provide(queries),
    })),
  ],
})
export class RechargesModule {}
