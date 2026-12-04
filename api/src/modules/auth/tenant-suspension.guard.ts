import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PUBLIC_ROUTE_KEY } from './application/public-route.decorator';
import { TenantSuspensionService } from './infra/tenant-suspension.service';
import type { RequestWithAuthContext } from './auth-context';

/** Session routes stay open, so the dashboard can say why and the person can sign out. */
const OPEN_PATH = /^\/v\d+\/auth\//;

/**
 * Blocks every request of a suspended account (dashboard, API keys, MCP), except the session
 * routes. The platform admin is never blocked, so the account can be reactivated.
 */
@Injectable()
export class TenantSuspensionGuard implements CanActivate {
  constructor(
    private readonly suspensions: TenantSuspensionService,
    private readonly reflector: Reflector = new Reflector(),
  ) {}

  canActivate(context: ExecutionContext): boolean {
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const request = context
      .switchToHttp()
      .getRequest<
        RequestWithAuthContext & { originalUrl?: string; url?: string }
      >();
    const auth = request.authContext;
    if (!auth || auth.isPlatformAdmin) return true;
    if (!this.suspensions.isSuspended(auth.activeTenantId)) return true;
    const path = request.originalUrl ?? request.url ?? '';
    if (OPEN_PATH.test(path)) return true;
    throw new ForbiddenException({
      code: 'ACCOUNT_SUSPENDED',
      message: 'This account is suspended. Contact support to reactivate it.',
    });
  }
}
