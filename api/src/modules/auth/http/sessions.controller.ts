import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { data } from '@/shared/http/response';
import type { RequestWithAuthContext } from '../auth-context';
import type { AuthSession } from '../domain/auth-session';
import { CookieSessionService } from '../application/cookie-session.service';

type SessionRequest = RequestWithAuthContext & {
  authMode?: string;
  authSession?: AuthSession;
};

/** The person's own browser session ("ver como o cliente", API keys and MCP cannot see or end them). */
function own(req: SessionRequest): { authUserId: string; sessionId: string } {
  const auth = req.authContext;
  const session = req.authSession;
  if (
    req.authMode !== 'cookie' ||
    !auth?.authUserId ||
    auth.mcpConnectionId ||
    !session ||
    session.impersonatorUserId
  )
    throw new ForbiddenException({
      code: 'SESSIONS_OWN_SESSION_REQUIRED',
      message:
        'Only the person, signed in to the dashboard, can manage sessions',
    });
  return { authUserId: auth.authUserId, sessionId: session.id };
}

/** Settings → Sessões e dispositivos. */
@Controller('auth/sessions')
@ApiExcludeController()
export class SessionsController {
  constructor(private readonly sessions: CookieSessionService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: SessionRequest) {
    const { authUserId, sessionId } = own(req);
    return data(await this.sessions.listDevices(authUserId, sessionId));
  }

  @Post('revoke-others')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async revokeOthers(@Req() req: SessionRequest) {
    const { authUserId, sessionId } = own(req);
    return data({
      revoked: await this.sessions.revokeOtherDevices(authUserId, sessionId),
    });
  }

  @Delete(':id')
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  async revoke(
    @Req() req: SessionRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    const { authUserId, sessionId } = own(req);
    await this.sessions.revokeDevice(authUserId, id, sessionId);
    return data({ revoked: true });
  }
}
