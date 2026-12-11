import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';
import type {
  AuthenticationResponseJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { Request, Response } from 'express';
import { data } from '@/shared/http/response';
import type { RequestWithAuthContext } from '../auth-context';
import type { AuthSession } from '../domain/auth-session';
import { CookiePolicyService } from '../application/cookie-policy.service';
import { MagicLinkService } from '../application/magic-link.service';
import { PasskeyService } from '../application/passkey.service';
import { PublicRoute } from '../application/public-route.decorator';
import { TwoFactorService } from '../application/two-factor.service';
import { loginDevice } from './login-device';
import { safeNextPath } from './oauth-flow';

export class RegisterPasskeyDto {
  @IsUUID()
  challengeId!: string;

  /** What the browser returned from `navigator.credentials.create()`, as JSON. */
  @IsObject()
  response!: RegistrationResponseJSON;

  @IsOptional()
  @IsString()
  @MaxLength(60)
  name?: string;
}

export class RenamePasskeyDto {
  @IsString()
  @Length(1, 60)
  name!: string;
}

export class PasskeyLoginDto {
  @IsUUID()
  challengeId!: string;

  /** What the browser returned from `navigator.credentials.get()`, as JSON. */
  @IsObject()
  response!: AuthenticationResponseJSON;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  next?: string;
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
      code: 'PASSKEY_SESSION_REQUIRED',
      message: 'Only the person, signed in to the dashboard, can change this',
    });
  return auth.authUserId;
}

const userAgentOf = (req: Request) => loginDevice(req).userAgent;

/** Settings → Passkeys. */
@Controller('auth/passkeys')
@ApiExcludeController()
export class PasskeysController {
  constructor(private readonly passkeys: PasskeyService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@Req() req: SessionRequest) {
    return data(await this.passkeys.list(ownUser(req)));
  }

  @Post('register/options')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async registerOptions(@Req() req: SessionRequest) {
    return data(await this.passkeys.registrationOptions(ownUser(req)));
  }

  @Post('register')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async register(@Req() req: SessionRequest, @Body() body: RegisterPasskeyDto) {
    return data(
      await this.passkeys.register(
        ownUser(req),
        body.challengeId,
        body.response,
        body.name,
        userAgentOf(req as unknown as Request),
      ),
    );
  }

  @Patch(':id')
  async rename(
    @Req() req: SessionRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() body: RenamePasskeyDto,
  ) {
    return data(await this.passkeys.rename(ownUser(req), id, body.name));
  }

  @Delete(':id')
  @HttpCode(200)
  async remove(
    @Req() req: SessionRequest,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    await this.passkeys.remove(ownUser(req), id);
    return data(null);
  }
}

/** "Entrar com passkey" on the login page: no e-mail, no code. */
@Controller('auth/passkeys/login')
@PublicRoute()
@ApiExcludeController()
export class PasskeyLoginController {
  constructor(
    private readonly passkeys: PasskeyService,
    private readonly magicLinks: MagicLinkService,
    private readonly twoFactor: TwoFactorService,
    private readonly cookies: CookiePolicyService,
  ) {}

  @Post('options')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async options() {
    return data(await this.passkeys.loginOptions());
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async login(
    @Req() req: Request,
    @Body() body: PasskeyLoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { authUserId } = await this.passkeys.verifyLogin(
      body.challengeId,
      body.response,
    );
    const next = body.next ? safeNextPath(body.next) : null;
    // The passkey already verified the person (fingerprint, face or PIN): it stands for both
    // steps. Only a platform admin without an authenticator still has to set one up.
    if (
      (await this.twoFactor.isRequired(authUserId)) &&
      !(await this.twoFactor.isEnabled(authUserId))
    ) {
      const pending = await this.twoFactor.beginLogin({
        authUserId,
        isNewUser: false,
        userAgent: 'passkey',
        next,
      });
      if (pending) {
        this.cookies.set(res, 'two_factor', pending.token, pending.expiresAt);
        return data({
          twoFactorRequired: true,
          setupRequired: pending.setupRequired,
          expiresAt: pending.expiresAt,
          isNewUser: false,
        });
      }
    }
    const session = await this.magicLinks.openSession(
      authUserId,
      false,
      'passkey',
      loginDevice(req),
    );
    this.cookies.set(res, 'session', session.sessionToken, session.expiresAt);
    return data({
      expiresAt: session.expiresAt,
      isNewUser: false,
      csrfToken: session.csrfToken,
      next,
    });
  }
}
