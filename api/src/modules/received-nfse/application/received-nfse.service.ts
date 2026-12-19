import { Injectable, NotFoundException } from '@nestjs/common';
import { parseNfseXml } from 'open-nfse';
import { CANCEL_EVENT_TYPES } from '@/modules/portal-sync/application/portal-event';
import { dayStart } from '@/modules/fiscal-events/application/fiscal-events.service';
import {
  ReceivedNfseRepository,
  type ReceivedNfse,
  type ReceivedNfseScope,
  type StoredReceivedNfse,
} from '../domain/received-nfse';

const DAY_MS = 86_400_000;
const SERVICE_MAX = 200;

/** The data of the note, read from its XML. A note that cannot be read still shows its key and date. */
export function readReceived(stored: StoredReceivedNfse): ReceivedNfse {
  const base: ReceivedNfse = {
    id: stored.id,
    accessKey: stored.accessKey,
    issuerTaxId: stored.accessKey.slice(9, 23),
    issuerName: null,
    number: null,
    issuedAt: null,
    amount: null,
    service: null,
    receivedAt: stored.receivedAt,
    status: stored.events.some((event) =>
      CANCEL_EVENT_TYPES.includes(event.eventType),
    )
      ? 'cancelled'
      : 'active',
    events: stored.events,
  };
  try {
    const inf = parseNfseXml(stored.xml).infNFSe;
    const dps = inf.DPS.infDPS;
    const description = dps.serv?.cServ?.xDescServ?.trim();
    return {
      ...base,
      issuerName: inf.emit.xNome?.trim() || null,
      number: inf.nNFSe ?? null,
      issuedAt: dps.dhEmi ? new Date(dps.dhEmi) : null,
      amount: typeof inf.valores?.vLiq === 'number' ? inf.valores.vLiq : null,
      service: description ? description.slice(0, SERVICE_MAX) : null,
    };
  } catch {
    return base;
  }
}

export interface ReceivedNfseQuery {
  /** YYYY-MM-DD, São Paulo; both days included. */
  from?: string;
  to?: string;
  q?: string;
  page: number;
  pageSize: number;
}

/** NFS-e recebidas: the notes other providers issued to the company, read from what the portal sync stored. */
@Injectable()
export class ReceivedNfseService {
  constructor(private readonly repository: ReceivedNfseRepository) {}

  async list(scope: ReceivedNfseScope, query: ReceivedNfseQuery) {
    const from = query.from ? dayStart(query.from, 'from') : undefined;
    const to = query.to
      ? new Date(dayStart(query.to, 'to').getTime() + DAY_MS)
      : undefined;
    const { items, total } = await this.repository.list(scope, {
      from,
      to,
      search: query.q,
      page: query.page,
      pageSize: query.pageSize,
    });
    return { items: items.map(readReceived), total };
  }

  /** The XML of the note or of one of its events, with a file name made of the key and the kind. */
  async xml(scope: ReceivedNfseScope, documentId: string) {
    const found = await this.repository.xml(scope, documentId);
    if (!found)
      throw new NotFoundException({
        code: 'RECEIVED_NFSE_NOT_FOUND',
        message: 'NFS-e recebida não encontrada',
      });
    const kind =
      found.documentType === 'EVENTO'
        ? `evento-${(found.eventType ?? 'evento').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
        : 'nfse';
    const key = found.accessKey.replace(/[^0-9A-Za-z]/g, '');
    return { name: `${key}-${kind}.xml`, xml: found.xml };
  }
}
