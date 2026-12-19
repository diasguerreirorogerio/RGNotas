import type { ExecutionEnvironment } from '@/shared/domain/execution-environment';

export interface ReceivedNfseScope {
  tenantId: string;
  environment: ExecutionEnvironment;
  companyId: string;
}

/** An event the national portal distributed for a received NFS-e (cancellation, the taker's answer and others). */
export interface ReceivedNfseEvent {
  /** Id of the portal document, to download its XML. */
  id: string;
  /** The portal's type, such as CANCELAMENTO or CONFIRMACAO_TOMADOR. */
  eventType: string;
  at: Date;
}

/** An NFS-e another provider issued to the company (as taker or intermediary), as the portal distributed it. */
export interface ReceivedNfse {
  id: string;
  accessKey: string;
  /** CNPJ (or CPF, padded with zeros) of the provider, from the access key. */
  issuerTaxId: string;
  issuerName: string | null;
  number: string | null;
  issuedAt: Date | null;
  /** Net value (vLiq), in reais. */
  amount: number | null;
  service: string | null;
  /** When the portal generated the document for the company. */
  receivedAt: Date;
  status: 'active' | 'cancelled';
  events: ReceivedNfseEvent[];
}

export interface ReceivedNfseFilter {
  from?: Date;
  to?: Date;
  /** CNPJ digits, or any text in the note (provider name, service). */
  search?: string;
  page: number;
  pageSize: number;
}

/** What is stored for one received note, before its XML is read. */
export interface StoredReceivedNfse {
  id: string;
  accessKey: string;
  xml: string;
  receivedAt: Date;
  events: ReceivedNfseEvent[];
}

/** A stored XML of a received NFS-e or of one of its events. */
export interface ReceivedNfseXml {
  accessKey: string;
  documentType: string;
  eventType: string | null;
  xml: string;
}

/** Reads what the portal sync already stores (portal_documents); never asks the portal anything. */
export abstract class ReceivedNfseRepository {
  abstract list(
    scope: ReceivedNfseScope,
    filter: ReceivedNfseFilter,
  ): Promise<{ items: StoredReceivedNfse[]; total: number }>;
  /** A document of a note received by the company (the note or one of its events), or null. */
  abstract xml(
    scope: ReceivedNfseScope,
    documentId: string,
  ): Promise<ReceivedNfseXml | null>;
}
