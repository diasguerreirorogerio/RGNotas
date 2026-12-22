import { Injectable } from '@nestjs/common';
import { OnlineStoreClient } from '../domain/online-order';

const API = 'https://api.tiendanube.com/v1';
const TIMEOUT_MS = 10_000;

export class OnlineStoreUnavailableError extends Error {
  readonly code = 'ONLINE_STORE_UNAVAILABLE';
}

/**
 * The Nuvemshop API, read with the store's access token. The token goes in the `Authentication`
 * header, as the Nuvemshop docs ask [não verificado], and the store and order ids are digits only,
 * so the address can only be Nuvemshop's.
 */
@Injectable()
export class NuvemshopClient extends OnlineStoreClient {
  async order(
    storeId: string,
    accessToken: string,
    orderId: string,
  ): Promise<unknown> {
    if (!/^\d+$/.test(storeId) || !/^\d+$/.test(orderId))
      throw new OnlineStoreUnavailableError('Invalid store or order id');
    let response: Response;
    try {
      response = await fetch(`${API}/${storeId}/orders/${orderId}`, {
        headers: {
          Authentication: `bearer ${accessToken}`,
          'User-Agent': 'RGNotas',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      throw new OnlineStoreUnavailableError(
        `Nuvemshop did not answer: ${error instanceof Error ? error.name : 'error'}`,
      );
    }
    if (!response.ok)
      throw new OnlineStoreUnavailableError(
        `Nuvemshop answered ${response.status}`,
      );
    return response.json();
  }
}
