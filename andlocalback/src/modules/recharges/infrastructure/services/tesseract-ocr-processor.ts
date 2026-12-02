import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { createWorker, OEM, PSM, Worker } from "tesseract.js";
import { OcrProcessor } from "../../application/ports/recharge.ports";
import { ReceiptUpload } from "../../domain/recharge.types";
import { ReceiptTextInterpreter } from "../../domain/ocr/receipt-text-interpreter";
import { prepareReceiptImage } from "./receipt-image-preparer";
import { PdfContent, readReceiptPdf } from "./receipt-pdf-reader";

/** Un comprobante ilegible no puede retener el worker indefinidamente. */
const OCR_TIMEOUT_MS = 30_000;
/* El texto de un PDF no se adivina: se lee tal cual. */
const PDF_CONFIDENCE = 100;
/* Formas de recorrer la imagen, de la más fiable a la más suelta. Ninguna sirve
   para todos los bancos: como bloque se salta cifras sobre fondos decorados
   (Produbanco); por columnas pierde filas de tablas. Solo se prueba la
   siguiente si a la lectura aún le falta algún dato. */
const PAGE_READINGS = [PSM.SINGLE_BLOCK, PSM.AUTO, PSM.SPARSE_TEXT];

type Reading = { text: string; confidence: number };

@Injectable()
export class TesseractOcrProcessor implements OcrProcessor, OnModuleDestroy {
  private readonly logger = new Logger(TesseractOcrProcessor.name);
  private workerPromise: Promise<Worker> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private readonly interpreter = new ReceiptTextInterpreter();

  async process(upload: ReceiptUpload) {
    const { text, confidence } = upload.mimeType === "application/pdf"
      ? await this.readPdf(upload.buffer)
      : await this.enqueue(() => this.readImage(upload.buffer));

    const analysis = this.interpreter.interpret(text, confidence);
    return {
      text: analysis.originalText,
      confidence: analysis.confidence,
      detectedAmounts: analysis.detectedAmounts.map((amount) => amount.toSafeNumber()),
      bank: analysis.bank,
      transactionDate: analysis.transactionDate?.toISOString() ?? null,
      bankReference: analysis.bankReference,
      orderingParty: analysis.orderingParty,
    };
  }

  async onModuleDestroy() {
    await this.disposeWorker();
  }

  private async readPdf(buffer: Buffer): Promise<Reading> {
    let content: PdfContent;
    try {
      content = await this.withTimeout(readReceiptPdf(buffer));
    } catch (error: unknown) {
      throw this.unreadable(error);
    }
    if (content.kind === "text") return { text: content.text, confidence: PDF_CONFIDENCE };
    const { image } = content;
    return this.enqueue(() => this.readImage(image));
  }

  private async readImage(buffer: Buffer): Promise<Reading> {
    let image: Buffer;
    try {
      image = await prepareReceiptImage(buffer);
    } catch (error: unknown) {
      throw this.unreadable(error);
    }
    try {
      return await this.withTimeout(this.readPages(image));
    } catch (error: unknown) {
      // Una imagen corrupta deja al worker en un estado del que no se recupera,
      // asi que se descarta para que el siguiente comprobante arranque limpio.
      await this.disposeWorker();
      throw this.unreadable(error);
    }
  }

  /* Las lecturas se unen en un solo texto: manda la primera y las demás solo
     completan lo que le faltó, porque el intérprete toma lo primero que encuentra. */
  private async readPages(image: Buffer): Promise<Reading> {
    const worker = await this.getWorker();
    const texts: string[] = [];
    const confidences: number[] = [];
    for (const mode of PAGE_READINGS) {
      await worker.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await worker.recognize(image);
      texts.push(data.text);
      confidences.push(data.confidence);
      const partial = this.interpreter.interpret(texts.join("\n"), data.confidence);
      if (partial.detectedAmounts.length > 0 && partial.transactionDate && partial.bankReference) break;
    }
    return {
      text: texts.join("\n"),
      confidence: Math.round(confidences.reduce((total, value) => total + value, 0) / confidences.length),
    };
  }

  /* De uno en uno: el modo de lectura es del worker, y dos comprobantes a la
     vez se lo cambiarían entre sí. */
  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private unreadable(error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    return new Error(`El comprobante no pudo leerse automaticamente: ${detail}`);
  }

  private getWorker() {
    // Sin errorHandler, tesseract.js relanza el fallo del worker fuera de toda
    // promesa y tumba el proceso. Con el, el rechazo llega a este await.
    this.workerPromise ??= createWorker("spa", OEM.LSTM_ONLY, {
      errorHandler: (reason: unknown) => {
        this.logger.error(`Fallo del worker OCR: ${reason instanceof Error ? reason.message : String(reason)}`);
      },
    });
    return this.workerPromise;
  }

  private async withTimeout<T>(work: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    try {
      return await Promise.race([
        work,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("tiempo de proceso agotado")), OCR_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async disposeWorker() {
    const pending = this.workerPromise;
    this.workerPromise = null;
    if (!pending) return;
    try {
      await (await pending).terminate();
    } catch {
      // Un worker ya caido no necesita terminarse.
    }
  }
}
