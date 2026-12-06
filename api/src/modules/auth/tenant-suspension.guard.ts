import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PUBLIC_ROUTE_KEY } from './application/public-route.decorator';
import { TenantSuspensionService } from './infra/tenant-suspension.service';
import { PlatformAdminPolicy } from './application/platform-admin.policy';
import type { RequestWithAuthContext } from './auth-context';

/** Session routes stay open, so the dashboard can say why and the person can sign out. */
const OPEN_PATH = /^\/v\d+\/auth\//;
/** Suspended for an unpaid plan: the billing page still works, so the account can pay. */
const PAY_PATH = /^\/v\d+\/(billing|plans)(\/|\?|$)/;

/**
 * Blocks every request of a suspended account (dashboard, API keys, MCP), except the session
 * routes. The platform admin is never blocked, so the account can be reactivated.
 */
@Injectable()
export class TenantSuspensionGuard implements CanActivate {
  constructor(
    private readonly suspensions: TenantSuspensionService,
    private readonly policy: PlatformAdminPolicy,
    private readonly reflector: Reflector = new Reflector(),
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const request = context.switchToHttp().getRequest<
      RequestWithAuthContext & {
        originalUrl?: string;
        url?: string;
        authSession?: { impersonatorUserId?: string | null };
      }
    >();
    const auth = request.authContext;
    if (!auth || auth.isPlatformAdmin) return true;
    // "Ver como o cliente": the admin's read-only view of the account still opens.
    if (request.authSession?.impersonatorUserId) return true;
    const kind = this.suspensions.kindOf(auth.activeTenantId);
    if (!kind) return true;
    const path = request.originalUrl ?? request.url ?? '';
    if (OPEN_PATH.test(path)) return true;
    if (kind === 'nonpayment' && PAY_PATH.test(path)) return true;
    // Only asked while blocking: the platform admin keeps working to reactivate it.
    if (auth.authUserId && (await this.policy.resolve(auth.authUserId)).isAdmin)
      return true;
    if (kind === 'nonpayment')
      throw new ForbiddenException({
        code: 'ACCOUNT_SUSPENDED_NONPAYMENT',
        message:
          'This account is suspended for an unpaid plan. Pay it on the billing page to reactivate it.',
      });
    throw new ForbiddenException({
      code: 'ACCOUNT_SUSPENDED',
      message: 'This account is suspended. Contact support to reactivate it.',
    });
  }
}
