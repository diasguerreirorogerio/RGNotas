import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsString, Length } from 'class-validator';
import type { Request, Response } from 'express';
import { data } from '@/shared/http/response';
import type { RequestWithAuthContext } from '../auth-context';
import type { AuthSession } from '../domain/auth-session';
import { CookiePolicyService } from '../application/cookie-policy.service';
import { loginDevice } from './login-device';
import { extractCookie } from '../application/cookie-reader';
import { MagicLinkService } from '../application/magic-link.service';
import { PublicRoute } from '../application/public-route.decorator';
import { TwoFactorService } from '../application/two-factor.service';
import { safeNextPath } from './oauth-flow';

export class TwoFactorCodeDto {
  /** The 6 digits of the app, or a recovery code (`xxxxx-xxxxx`). */
  @IsString()
  @Length(6, 20)
  code!: string;
}

type SessionRequest = RequestWithAuthContext & {
  authMode?: string;
  authSession?: AuthSession;
};

/** The signed-in person, in their own browser session (no API key, no MCP, no "view as"). */
function ownUser(req: SessionRequest): string {
  const auth = req.authContext;
  if (
    req.authMode !== 'cookie' ||
    !auth?.authUserId ||
    auth.mcpConnectionId ||
    req.authSession?.impersonatorUserId
  )
    throw new ForbiddenException({
      code: 'TWO_FACTOR_SESSION_REQUIRED',
      message: 'Only the person, signed in to the dashboard, can change this',
    });
  return auth.authUserId;
}

/** Settings → Verificação em duas etapas. */
@Controller('auth/two-factor')
@ApiExcludeController()
export class TwoFactorController {
  constructor(private readonly twoFactor: TwoFactorService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async status(@Req() req: SessionRequest) {
    return data(await this.twoFactor.status(ownUser(req)));
  }

  @Post('setup')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async setup(@Req() req: SessionRequest) {
    return data(await this.twoFactor.startSetup(ownUser(req)));
  }

  @Post('enable')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async enable(@Req() req: SessionRequest, @Body() body: TwoFactorCodeDto) {
    return data({
      recoveryCodes: await this.twoFactor.enable(ownUser(req), body.code),
    });
  }

  @Post('disable')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async disable(@Req() req: SessionRequest, @Body() body: TwoFactorCodeDto) {
    await this.twoFactor.disable(ownUser(req), body.code);
    return data({ enabled: false });
  }

  @Post('recovery-codes')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async recoveryCodes(
    @Req() req: SessionRequest,
    @Body() body: TwoFactorCodeDto,
  ) {
    return data({
      recoveryCodes: await this.twoFactor.regenerateRecoveryCodes(
        ownUser(req),
        body.code,
      ),
    });
  }
}

/**
 * The second step of a sign-in. The code login or the Google/GitHub callback leaves a short-lived
 * cookie (10 minutes, httpOnly, SameSite=Lax) instead of the session; these routes read it.
 */
@Controller('auth/two-factor/challenge')
@PublicRoute()
@ApiExcludeController()
export class TwoFactorChallengeController {
  constructor(
    private readonly twoFactor: TwoFactorService,
    private readonly magicLinks: MagicLinkService,
    private readonly cookies: CookiePolicyService,
  ) {}

  private token(req: Request): string | undefined {
    return extractCookie(req, this.cookies.name('two_factor'));
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  async read(@Req() req: Request) {
    const challenge = await this.twoFactor.readChallenge(this.token(req));
    return data({
      expiresAt: challenge.expiresAt,
      setupRequired: challenge.setupRequired,
    });
  }

  @Post('setup')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async setup(@Req() req: Request) {
    return data(await this.twoFactor.challengeSetup(this.token(req)));
  }

  @Post('verify')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async verify(
    @Req() req: Request,
    @Body() body: TwoFactorCodeDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const done = await this.twoFactor.completeLogin(this.token(req), body.code);
    this.cookies.clear(res, 'two_factor');
    const session = await this.magicLinks.openSession(
      done.authUserId,
      done.isNewUser,
      done.userAgent,
      loginDevice(req),
    );
    this.cookies.set(res, 'session', session.sessionToken, session.expiresAt);
    return data({
      expiresAt: session.expiresAt,
      isNewUser: session.isNewUser,
      csrfToken: session.csrfToken,
      recoveryCodes: done.recoveryCodes,
      next: done.next ? safeNextPath(done.next) : null,
    });
  }
}
