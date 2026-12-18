import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { PublicRoute } from '@/modules/auth/application/public-route.decorator';
import { PaymentSettingsService } from '../application/payment-settings.service';

class SignupOfferDto {
  @ApiProperty({
    description: 'Notes a new account gets once, free, at sign-up; 0 = none.',
  })
  welcome_free_notes!: number;
}

/** What a new account gets, so the sign-up and landing pages show the admin's choice. */
@Controller('signup-offer')
@PublicRoute()
@ApiTags('plans')
export class SignupOfferController {
  constructor(private readonly settings: PaymentSettingsService) {}

  @Get()
  @ApiOperation({ summary: 'What a new account gets at sign-up' })
  @ApiOkResponse({ type: SignupOfferDto })
  offer(): SignupOfferDto {
    return { welcome_free_notes: this.settings.welcomeFreeNotes() };
  }
}
