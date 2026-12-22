import {
  Body,
  Controller,
  Get,
  HttpCode,
  Optional,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { RequestWithAuthContext } from '@/modules/auth/auth-context';
import {
  ExecutionEnvironmentGuard,
  executionEnvironment,
} from '@/modules/auth/execution-environment.guard';
import { RequirePermission } from '@/modules/auth/require-permission.decorator';
import { AccountAuditRecorder } from '@/modules/account-audit/domain/account-audit';
import { CompanyService } from '@/modules/company/application/company.service';
import { recordSafely } from '@/shared/audit/record-safely';
import { data } from '@/shared/http/response';
import { RawResponse } from '@/shared/http/response.interceptor';
import { PurchaseNotesService } from '../application/purchase-notes.service';
import { PurchaseNotesZipService } from '../application/purchase-notes-zip.service';
import type { NoteScope } from '../domain/purchase-note';
import {
  ImportPurchaseNoteDto,
  ListPurchaseNotesQueryDto,
  ManifestPurchaseNoteDto,
  QueueXmlDto,
  SetAutoRequestXmlDto,
  SetAutoSyncDto,
  ZipPurchaseNotesQueryDto,
  RecoverNsuDto,
} from './purchase-notes.dto';

const ISSUE = ['nfse.invoices.issue', 'nfe.documents.issue'] as const;

/**
 * Dashboard → Produtos → Notas de compra: the NF-e the SEFAZ has for the company's CNPJ. Kept out of
 * the public API: it talks to the SEFAZ with the company's certificate on the person's click.
 */
@Controller('companies/:companyId/purchase-notes')
@UseGuards(ExecutionEnvironmentGuard)
@ApiExcludeController()
export class PurchaseNotesController {
  constructor(
    private readonly notes: PurchaseNotesService,
    private readonly companies: CompanyService,
    private readonly zips: PurchaseNotesZipService,
    @Optional() private readonly audit?: AccountAuditRecorder,
  ) {}

  /** The company must belong to the active tenant and environment (404 otherwise). */
  private async scope(
    companyId: string,
    req: RequestWithAuthContext,
  ): Promise<NoteScope> {
    const auth = req.authContext!;
    const environment = executionEnvironment(auth);
    await this.companies.findById(companyId, auth.activeTenantId, environment);
    return { tenantId: auth.activeTenantId, environment, companyId };
  }

  @Get()
  @RequirePermission('nfe.documents.view')
  async list(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: ListPurchaseNotesQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const scope = await this.scope(companyId, req);
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const [result, state] = await Promise.all([
      this.notes.list(scope, page, pageSize),
      this.notes.syncState(scope),
    ]);
    return data({ ...result, page, pageSize, sync: state });
  }

  /**
   * "Baixar ZIP": the full XML of the marked notes or of a period, with a sheet of every note.
   * Reads only what is kept here; nothing goes to the SEFAZ.
   */
  @RawResponse()
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Get('zip')
  @RequirePermission('nfe.documents.view')
  async zip(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Query() query: ZipPurchaseNotesQueryDto,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const { fileName, stream } = await this.zips.open(
      await this.scope(companyId, req),
      { ids: query.ids?.split(','), from: query.from, to: query.to },
    );
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Cache-Control', 'no-store');
    return new StreamableFile(stream);
  }

  /** "Buscar agora": reads what is new at the SEFAZ (respects its one-hour wait). */
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('sync')
  @HttpCode(200)
  @RequirePermission([...ISSUE])
  async sync(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(await this.notes.sync(await this.scope(companyId, req)));
  }

  /** "Recuperar NSU": one NSU again, within the 20 queries per hour of the SEFAZ. */
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post('recover-nsu')
  @HttpCode(200)
  @RequirePermission([...ISSUE])
  async recoverNsu(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() dto: RecoverNsuDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.notes.recoverNsu(await this.scope(companyId, req), dto.nsu),
    );
  }

  @Put('auto-sync')
  @RequirePermission([...ISSUE])
  async setAutoSync(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() dto: SetAutoSyncDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.notes.setAutoSync(
        await this.scope(companyId, req),
        dto.autoSync,
      ),
    );
  }

  /**
   * "Pedir XML completo das marcadas": the notes go into the queue; the worker registers each
   * Ciência and asks for the full XML, at most 20 key queries per hour.
   */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('xml-queue')
  @HttpCode(200)
  @RequirePermission([...ISSUE])
  async queueXml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() dto: QueueXmlDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.notes.queueXml(await this.scope(companyId, req), dto.ids),
    );
  }

  /** "Pedir o XML completo de toda nota nova": each new note goes into the queue. */
  @Put('auto-request-xml')
  @RequirePermission([...ISSUE])
  async setAutoRequestXml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Body() dto: SetAutoRequestXmlDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.notes.setAutoRequestXml(
        await this.scope(companyId, req),
        dto.autoRequestXml,
      ),
    );
  }

  /** "Baixar XML completo": registers the Ciência da Operação (once) and asks for the full XML. */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':noteId/request-xml')
  @HttpCode(200)
  @RequirePermission([...ISSUE])
  async requestXml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('noteId', new ParseUUIDPipe()) noteId: string,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.notes.requestXml(await this.scope(companyId, req), noteId),
    );
  }

  /**
   * "Responder à SEFAZ": confirms the operation, says it is unknown or that it did not happen. Once
   * per note, on the person's click, with the company's certificate.
   */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':noteId/manifestation')
  @HttpCode(200)
  @RequirePermission([...ISSUE])
  async manifest(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('noteId', new ParseUUIDPipe()) noteId: string,
    @Body() dto: ManifestPurchaseNoteDto,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.notes.manifest(
        await this.scope(companyId, req),
        noteId,
        dto.kind,
        dto.reason ?? null,
      ),
    );
  }

  @Get(':noteId/xml')
  @RequirePermission('nfe.documents.view')
  async xml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('noteId', new ParseUUIDPipe()) noteId: string,
    @Req() req: RequestWithAuthContext,
    @Res() res: Response,
  ) {
    const file = await this.notes.xml(await this.scope(companyId, req), noteId);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
    res.send(file.xml);
  }

  /** "Devolver ao fornecedor": the devolução draft of the note (read only). */
  @Get(':noteId/return-draft')
  @RequirePermission([...ISSUE])
  async returnDraft(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('noteId', new ParseUUIDPipe()) noteId: string,
    @Req() req: RequestWithAuthContext,
  ) {
    return data(
      await this.notes.returnDraft(await this.scope(companyId, req), noteId),
    );
  }

  /** The events the SEFAZ distributed for the note (cancelamento, carta de correção...). */
  @Get(':noteId/events')
  @RequirePermission('nfe.documents.view')
  async events(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('noteId', new ParseUUIDPipe()) noteId: string,
    @Req() req: RequestWithAuthContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return data(
      await this.notes.events(await this.scope(companyId, req), noteId),
    );
  }

  @Get('events/:eventId/xml')
  @RequirePermission('nfe.documents.view')
  async eventXml(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('eventId', new ParseUUIDPipe()) eventId: string,
    @Req() req: RequestWithAuthContext,
    @Res() res: Response,
  ) {
    const file = await this.notes.eventXml(
      await this.scope(companyId, req),
      eventId,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.name}"`);
    res.send(file.xml);
  }

  /** "Importar para produtos": `dryRun` true shows the preview; false saves (the person's click). */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post(':noteId/import')
  @HttpCode(200)
  @RequirePermission([...ISSUE])
  async import(
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @Param('noteId', new ParseUUIDPipe()) noteId: string,
    @Body() dto: ImportPurchaseNoteDto,
    @Req() req: RequestWithAuthContext,
  ) {
    const scope = await this.scope(companyId, req);
    const result = await this.notes.import(scope, noteId, {
      markupPercent: dto.markupPercent ?? 0,
      addToStock: dto.addToStock === true,
      dryRun: dto.dryRun,
    });
    if (!result.dryRun && this.audit)
      await recordSafely(this.audit, {
        tenantId: scope.tenantId,
        action: 'product.imported',
        target: { type: 'company', id: companyId },
        metadata: {
          source: 'purchase_xml',
          origin: 'sefaz',
          created: result.totals.created,
          updated: result.totals.updated,
        },
      });
    return data(result);
  }
}
