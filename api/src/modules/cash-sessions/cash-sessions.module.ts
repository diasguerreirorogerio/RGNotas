import { Module } from '@nestjs/common';
import { AuthModule } from '@/modules/auth/auth.module';
import { CashSessionsService } from './application/cash-sessions.service';
import { CashSessionsRepository } from './domain/cash-session';
import { CashSessionsController } from './http/cash-sessions.controller';
import { TypeormCashSessionsRepository } from './infra/typeorm-cash-sessions.repository';

/** Caixa por operador of the quick sale. */
@Module({
  imports: [AuthModule],
  controllers: [CashSessionsController],
  providers: [
    CashSessionsService,
    {
      provide: CashSessionsRepository,
      useClass: TypeormCashSessionsRepository,
    },
  ],
})
export class CashSessionsModule {}
