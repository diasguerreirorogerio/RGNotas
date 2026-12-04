import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ApplicationError } from '@/shared/errors/application-error';
import { Reflector } from '@nestjs/core';
import { PUBLIC_ROUTE_KEY } from '@/modules/auth/application/public-route.decorator';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import { PlatformAdminPolicy } from '@/modules/auth/application/platform-admin.policy';
import { PlatformCommunicationService } from './infra/platform-communication.service';

/** Session routes stay open, so the dashboard can say why and the person can sign out. */
const OPEN_PATH = /^\/v\d+\/auth\//;

/** 503 with its own code and message: planned, so it is not reported as a failure. */
export const maintenanceError = (message: string | null) =>
  new ApplicationError({
    code: 'ERROR_MAINTENANCE',
    kind: 'dependency',
    retryable: true,
    expected: true,
    safeMessage:
      message ?? 'The service is under maintenance. Please try again later.',
  });

/**
 * Maintenance mode (Admin → Comunicação): every signed-in request answers 503 MAINTENANCE, except
 * the session routes and the platform admin. Public routes (payment and portal webhooks, the
 * status) keep working, and so does the worker.
 */
@Injectable()
export class MaintenanceGuard implements CanActivate {
  constructor(
    private readonly communication: PlatformCommunicationService,
    private readonly policy: PlatformAdminPolicy,
    private readonly reflector: Reflector = new Reflector(),
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { enabled, message } = this.communication.maintenance();
    if (!enabled) return true;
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
    if (OPEN_PATH.test(request.originalUrl ?? request.url ?? '')) return true;
    // Only asked while blocking: the platform admin keeps working to turn it off.
    if (auth.authUserId && (await this.policy.resolve(auth.authUserId)).isAdmin)
      return true;
    throw maintenanceError(message);
  }
}
