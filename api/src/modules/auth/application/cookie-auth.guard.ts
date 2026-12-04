import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { AuthContextService } from './auth-context.service';
import { CookieSessionService } from './cookie-session.service';
import { CookiePolicyService } from './cookie-policy.service';
import { extractCookie } from './cookie-reader';
import { Reflector } from '@nestjs/core';
import { PUBLIC_ROUTE_KEY } from './public-route.decorator';
import type { AuthSession } from '../domain/auth-session';

type HttpRequest = {
  headers?: Record<string, string | string[] | undefined>;
  cookies?: Record<string, string>;
  authContext?: unknown;
  authMode?: 'api_key' | 'bearer' | 'cookie';
  authSession?: AuthSession;
  method?: string;
  originalUrl?: string;
  url?: string;
};

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Leaving "ver como o cliente" is a sign-out of the customer's session. */
const IMPERSONATION_EXIT = /^\/v\d+\/auth\/session\/logout(?:\?|$)/;

@Injectable()
export class CookieAuthGuard implements CanActivate {
  private readonly logger = new Logger(CookieAuthGuard.name);

  constructor(
    private readonly cookieSessionService: CookieSessionService,
    private readonly authContextService: AuthContextService,
    private readonly cookies: CookiePolicyService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    )
      return true;
    const request = context.switchToHttp().getRequest<HttpRequest>();
    if (request.authContext && request.authMode === 'api_key') return true;

    const cookieValue = extractCookie(request, this.cookies.name('session'));
    if (!cookieValue) {
      throw new UnauthorizedException({
        code: 'SESSION_REQUIRED',
        message: 'Session cookie is required',
      });
    }

    const own = await this.cookieSessionService.validateSession(cookieValue);
    if (!own) {
      throw new UnauthorizedException({
        code: 'SESSION_EXPIRED',
        message: 'Invalid or expired session',
      });
    }
    const session = (await this.impersonation(request, own)) ?? own;
    if (session.impersonatorUserId) this.readOnly(request, session);

    request.authContext = {
      ...(await this.authContextService.buildForAuthUser(
        session.authUserId,
        'rgnotas',
        session.activeTenantId ?? undefined,
      )),
      sessionId: session.id,
    };
    request.authSession = session;
    request.authMode = 'cookie';
    return true;
  }

  /**
   * "Ver como o cliente": the customer's read-only session, in its own cookie. It only counts next
   * to the session of the admin who opened it, so the cookie alone is worth nothing; once it
   * expires (30 minutes) the admin is simply back in their own session.
   */
  private async impersonation(
    request: HttpRequest,
    own: AuthSession,
  ): Promise<AuthSession | null> {
    const value = extractCookie(request, this.cookies.name('impersonation'));
    if (!value) return null;
    const session = await this.cookieSessionService.validateSession(value);
    if (!session?.impersonatorUserId) return null;
    return session.impersonatorUserId === own.authUserId ? session : null;
  }

  private readOnly(request: HttpRequest, session: AuthSession): void {
    const method = (request.method ?? 'GET').toUpperCase();
    const path = request.originalUrl ?? request.url ?? '';
    this.logger.log({
      event: 'impersonated_request',
      impersonatorUserId: session.impersonatorUserId,
      authUserId: session.authUserId,
      tenantId: session.activeTenantId,
      method,
      path: path.split('?')[0],
    });
    if (SAFE_METHODS.has(method) || IMPERSONATION_EXIT.test(path)) return;
    throw new ForbiddenException({
      code: 'IMPERSONATION_READ_ONLY',
      message: 'Viewing as the customer is read-only.',
    });
  }
}
