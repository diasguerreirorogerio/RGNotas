import { PlatformCommunicationService } from '@/modules/platform-communication/infra/platform-communication.service';
import { maintenanceError } from '@/modules/platform-communication/maintenance.guard';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { TenantSuspensionService } from '../auth/infra/tenant-suspension.service';
import type { AuthContext } from '../auth/auth-context';
import type { Request, Response } from 'express';
import { McpAuthService } from './mcp-auth.service';
import { McpUrlService } from './mcp-urls.service';

type McpTokenPayload = {
  sub: string;
  tenant_id: string;
  scopes: string[];
  environment?: 'test' | 'live';
  session_id?: string;
  connection_id?: string;
};

@Injectable()
export class McpAuthGuard implements CanActivate {
  // Typed as McpAuthService so Nest's DI metadata resolves the concrete
  // token (`any` would emit `Object` and break constructor injection).
  constructor(
    private readonly authService: McpAuthService,
    private readonly urls: McpUrlService,
    @Optional() private readonly suspensions?: TenantSuspensionService,
    @Optional() private readonly communication?: PlatformCommunicationService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<
      Request & {
        authContext?: AuthContext;
        deferredRateLimitReady?: boolean;
      }
    >();
    const header = req.headers['authorization'] ?? '';
    const token = header.replace(/^Bearer\s+/i, '').trim();
    let payload: McpTokenPayload;
    try {
      if (!token)
        throw new UnauthorizedException({
          code: 'MCP_AUTH_INVALID',
          message: 'Missing authorization header',
        });
      payload = await this.authService.validateAccessToken(token);
    } catch (error) {
      // RFC 9728: tell MCP clients where to discover the authorization server.
      ctx
        .switchToHttp()
        .getResponse<Response>()
        .setHeader(
          'WWW-Authenticate',
          `Bearer resource_metadata="${this.urls.resourceMetadataUrl(req)}"`,
        );
      throw error;
    }
    // A suspended account (Admin → Usuários) is blocked here too: /mcp skips the global guards.
    const suspended = this.suspensions?.kindOf(payload.tenant_id);
    if (suspended === 'nonpayment')
      throw new ForbiddenException({
        code: 'ACCOUNT_SUSPENDED_NONPAYMENT',
        message:
          'This account is suspended for an unpaid plan. Pay it on the billing page to reactivate it.',
      });
    if (suspended)
      throw new ForbiddenException({
        code: 'ACCOUNT_SUSPENDED',
        message: 'This account is suspended. Contact support to reactivate it.',
      });
    const maintenance = this.communication?.maintenance();
    if (maintenance?.enabled) throw maintenanceError(maintenance.message);
    req.authContext = buildMcpAuthContext(payload); // maps JWT payload → minimal AuthContext
    req.deferredRateLimitReady = true;
    return true;
  }
}

export function buildMcpAuthContext(payload: McpTokenPayload): AuthContext {
  return {
    authUserId: payload.sub,
    userId: payload.sub,
    productKey: 'rgnotas',
    tenantId: payload.tenant_id,
    activeTenantId: payload.tenant_id,
    role: 'admin',
    contextType: 'tenant',
    platformRole: null,
    platformPermissions: [],
    permissions: payload.scopes,
    scope: payload.scopes.join(' '),
    membershipId: undefined,
    isPlatformAdmin: false,
    sessionId: payload.session_id,
    mcpConnectionId: payload.connection_id,
    executionEnvironment: payload.environment ?? 'test',
    clientId: 'rgnotas-mcp',
  };
}
