import { Controller, Get, Logger, Param, Res } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { PublicRoute } from '@/modules/auth/application/public-route.decorator';
import { RawResponse } from '@/shared/http/response.interceptor';
import { CustomerPortalService } from '../customer-portal.service';
import { CUSTOMER_PAGE_CSP, renderCustomerPage } from './customer-portal-page';

const MINUTE_MS = 60_000;
const NOT_FOUND =
  'Este link não existe ou foi trocado. Peça um novo link a quem emitiu as suas notas.';
const UNAVAILABLE =
  'A página não pôde ser aberta agora. Tente de novo em alguns minutos.';

/**
 * The page of a customer (`/c/<token>`), on the API address (outside `/v1`): plain HTML without
 * scripts, never indexed or cached. The token is the only credential.
 */
@ApiExcludeController()
@PublicRoute()
@RawResponse()
@Controller('c')
export class CustomerPortalPageController {
  private readonly logger = new Logger(CustomerPortalPageController.name);

  constructor(private readonly portal: CustomerPortalService) {}

  @Get(':token')
  @Throttle({ default: { limit: 30, ttl: MINUTE_MS } })
  async page(
    @Param('token') token: string,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', CUSTOMER_PAGE_CSP);
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const page = await this.portal.page(token);
      if (!page) {
        res.status(404).type('text/plain; charset=utf-8').send(NOT_FOUND);
        return;
      }
      res
        .status(200)
        .type('text/html; charset=utf-8')
        .send(renderCustomerPage(page));
    } catch (error: unknown) {
      this.logger.warn({ err: error }, 'Customer page could not be built');
      res.status(503).type('text/plain; charset=utf-8').send(UNAVAILABLE);
    }
  }
}
