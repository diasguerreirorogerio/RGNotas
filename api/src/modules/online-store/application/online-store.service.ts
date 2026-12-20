import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SecretsCipherService } from '@/infra/shared/secrets-cipher.service';
import {
  OnlineStoreClient,
  OnlineStoreRepository,
  mapNuvemshopOrder,
  parseNuvemshopEvent,
  validNuvemshopSignature,
  type OnlineOrder,
  type OnlineOrderStatus,
  type OnlineStoreConnection,
  type OnlineStoreScope,
} from '../domain/online-order';

/** The Nuvemshop events that bring an order to issue. */
const PAID_EVENTS = new Set(['order/paid']);
/** Notes that never existed at the SEFAZ, or were undone: they do not bill an order. */
const DEAD_NOTE_STATUSES = ['rejected', 'denied', 'cancelled', 'discarded'];

export interface OnlineStoreConnectionView extends OnlineStoreConnection {
  /** The address to paste in the Nuvemshop app's webhook for `order/paid`; null without PUBLIC_API_URL. */
  webhookUrl: string | null;
}

const notFound = () =>
  new NotFoundException({
    code: 'ONLINE_ORDER_NOT_FOUND',
    message: 'Online order not found',
  });

/** Loja virtual: the store's paid orders, waiting for their NF-e. */
@Injectable()
export class OnlineStoreService {
  private readonly logger = new Logger(OnlineStoreService.name);

  constructor(
    private readonly repo: OnlineStoreRepository,
    private readonly client: OnlineStoreClient,
    private readonly cipher: SecretsCipherService,
    private readonly config: ConfigService,
  ) {}

  private view(connection: OnlineStoreConnection): OnlineStoreConnectionView {
    const origin = this.config.get<string>('PUBLIC_API_URL');
    return {
      ...connection,
      webhookUrl: origin
        ? `${new URL(origin).origin}/v1/online-stores/inbound/${connection.publicId}`
        : null,
    };
  }

  async connections(
    scope: OnlineStoreScope,
  ): Promise<OnlineStoreConnectionView[]> {
    return (await this.repo.connections(scope)).map((c) => this.view(c));
  }

  async connect(
    scope: OnlineStoreScope,
    input: {
      companyId: string;
      storeId: string;
      accessToken: string;
      appSecret: string;
    },
  ): Promise<OnlineStoreConnectionView> {
    if (!(await this.repo.companyBelongs(scope, input.companyId)))
      throw new NotFoundException({
        code: 'COMPANY_NOT_FOUND',
        message: 'Company not found',
      });
    const connection = await this.repo.saveConnection(scope, {
      companyId: input.companyId,
      publicId: randomBytes(18).toString('base64url'),
      storeId: input.storeId,
      accessTokenEnc: this.cipher.encrypt(input.accessToken),
      appSecretEnc: this.cipher.encrypt(input.appSecret),
    });
    return this.view(connection);
  }

  async disconnect(scope: OnlineStoreScope, id: string): Promise<void> {
    if (!(await this.repo.deleteConnection(scope, id)))
      throw new NotFoundException({
        code: 'ONLINE_STORE_NOT_FOUND',
        message: 'Store not found',
      });
  }

  /**
   * A webhook from the store. The signature is checked before anything is read; a paid order is
   * fetched from the Nuvemshop API (the webhook only names it) and saved once. Anything else is
   * acknowledged and ignored.
   */
  async receive(
    publicId: string,
    rawBody: Buffer,
    signature: string | undefined,
  ): Promise<{ saved: boolean }> {
    const connection = await this.repo.byPublicId(publicId);
    // The same answer for an unknown address and a bad signature: nothing to learn from it.
    const refuse = () =>
      new UnauthorizedException({
        code: 'ONLINE_STORE_SIGNATURE_INVALID',
        message: 'Invalid signature',
      });
    if (!connection) throw refuse();
    const secret = this.cipher.decrypt(connection.appSecretEnc);
    if (!validNuvemshopSignature(rawBody, secret, signature)) throw refuse();
    const event = parseNuvemshopEvent(rawBody);
    if (!event || event.storeId !== connection.storeId)
      return { saved: false };
    if (!PAID_EVENTS.has(event.event)) return { saved: false };
    let order: unknown;
    try {
      order = await this.client.order(
        connection.storeId,
        this.cipher.decrypt(connection.accessTokenEnc),
        event.orderId,
      );
    } catch (error) {
      this.logger.warn(
        `Could not read order ${event.orderId} of store ${connection.storeId}: ${String(error)}`,
      );
      // Nuvemshop sends the webhook again when it gets an error.
      throw new ServiceUnavailableException({
        code: 'ONLINE_STORE_UNAVAILABLE',
        message: 'Could not read the order from the store',
      });
    }
    const mapped = mapNuvemshopOrder(
      order,
      await this.repo.catalog(connection),
    );
    if (!mapped.externalId || mapped.items.length === 0)
      return { saved: false };
    return { saved: await this.repo.saveOrder(connection, mapped) };
  }

  orders(
    scope: OnlineStoreScope,
    status?: OnlineOrderStatus,
  ): Promise<OnlineOrder[]> {
    return this.repo.orders(scope, status);
  }

  async order(scope: OnlineStoreScope, id: string): Promise<OnlineOrder> {
    const order = await this.repo.order(scope, id);
    if (!order) throw notFound();
    return order;
  }

  async setStatus(
    scope: OnlineStoreScope,
    id: string,
    status: 'pending' | 'ignored',
  ): Promise<OnlineOrder> {
    const order = await this.repo.setStatus(scope, id, status);
    if (order) return order;
    await this.order(scope, id);
    throw new ConflictException({
      code: 'ONLINE_ORDER_ALREADY_INVOICED',
      message: 'The order already became a note',
    });
  }

  /** The NF-e issued from the order: same company, still alive; the same note again is a no-op. */
  async linkNote(
    scope: OnlineStoreScope,
    id: string,
    documentId: string,
  ): Promise<OnlineOrder> {
    const order = await this.order(scope, id);
    if (order.status === 'invoiced') {
      if (order.nfeDocumentId === documentId) return order;
      throw new ConflictException({
        code: 'ONLINE_ORDER_ALREADY_INVOICED',
        message: 'The order already became another note',
      });
    }
    const note = await this.repo.note(scope, documentId);
    if (!note || note.companyId !== order.companyId)
      throw new BadRequestException({
        code: 'ONLINE_ORDER_NOTE_MISMATCH',
        message: 'The note is not of the company of the order',
      });
    if (DEAD_NOTE_STATUSES.includes(note.status))
      throw new BadRequestException({
        code: 'ONLINE_ORDER_NOTE_NOT_ISSUED',
        message: 'The note was rejected, denied or cancelled',
      });
    const linked = await this.repo.markInvoiced(scope, id, documentId);
    return linked ?? this.linkNote(scope, id, documentId);
  }
}
