import {
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import archiver from 'archiver';
import { once } from 'node:events';
import type { Readable } from 'node:stream';
import {
  PurchaseNotesRepository,
  type NoteScope,
  type PurchaseNote,
  type PurchaseNoteSelection,
} from '../domain/purchase-note';

/** Notes marked by hand in one ZIP. */
export const ZIP_MAX_IDS = 100;
/** Notes of a period in one ZIP; more asks for a shorter period. */
export const ZIP_MAX_NOTES = 1000;
/** The longest period, in days. */
export const ZIP_MAX_DAYS = 366;
const DAY_MS = 86_400_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** São Paulo has no daylight saving time since 2019. */
const SAO_PAULO_OFFSET = '-03:00';

export interface ZipRequest {
  ids?: string[];
  from?: string;
  to?: string;
}

function invalid(message: string): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: 'PURCHASE_NOTES_ZIP_SELECTION_INVALID',
    message,
  });
}

/** A `YYYY-MM-DD` day as the instant its São Paulo midnight starts; undefined if it is no date. */
function dayStart(value: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T00:00:00${SAO_PAULO_OFFSET}`);
  return Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !==
      new Date(date.getTime() + 3 * 3_600_000).toISOString().slice(0, 10)
    ? undefined
    : date;
}

/** Marked notes, or a period of up to 366 days (both days included, São Paulo time). */
export function parseSelection(request: ZipRequest): PurchaseNoteSelection {
  const ids = (request.ids ?? []).map((id) => id.trim()).filter(Boolean);
  if (ids.length > 0) {
    if (ids.some((id) => !UUID.test(id)))
      throw invalid('Alguma nota marcada não foi reconhecida');
    if (ids.length > ZIP_MAX_IDS)
      throw invalid(`Marque no máximo ${ZIP_MAX_IDS} notas por vez`);
    return { ids: [...new Set(ids)] };
  }
  const from = dayStart(request.from ?? '');
  const toDay = dayStart(request.to ?? '');
  if (!from || !toDay)
    throw invalid('Escolha as notas ou um período com início e fim');
  const to = new Date(toDay.getTime() + DAY_MS);
  if (to <= from) throw invalid('O fim do período vem antes do início');
  if (to.getTime() - from.getTime() > ZIP_MAX_DAYS * DAY_MS)
    throw invalid(`O período pode ter até ${ZIP_MAX_DAYS} dias`);
  return { from, to };
}

const MANIFESTATION: Record<string, string> = {
  confirmed: 'confirmada',
  unknown: 'desconhecida',
  not_done: 'não realizada',
};
const STATUS: Record<string, string> = {
  authorized: 'autorizada',
  denied: 'denegada',
  cancelled: 'cancelada',
};

function cell(value: string): string {
  // A leading =, +, - or @ would run as a formula in a spreadsheet.
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return /[;"\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

function saoPauloDay(date: Date | null): string {
  return date
    ? new Date(date.getTime() - 3 * 3_600_000).toISOString().slice(0, 10)
    : '';
}

/** The sheet of the ZIP: every selected note, with whether its full XML is inside. */
export function summaryCsv(notes: PurchaseNote[]): string {
  const header = [
    'chave',
    'fornecedor_cnpj',
    'fornecedor',
    'emissao',
    'valor',
    'situacao',
    'xml_completo',
    'resposta',
  ];
  const lines = notes.map((note) =>
    [
      note.accessKey,
      note.issuerTaxId,
      note.issuerName,
      saoPauloDay(note.issuedAt),
      note.totalAmount.replace('.', ','),
      STATUS[note.status] ?? note.status,
      note.hasFullXml ? 'sim' : 'não',
      note.manifestation ? (MANIFESTATION[note.manifestation] ?? '') : '',
    ]
      .map(cell)
      .join(';'),
  );
  return `\uFEFF${[header.join(';'), ...lines].join('\r\n')}\r\n`;
}

/**
 * "Baixar ZIP": the full XML of the marked notes, or of those issued in a period, plus a sheet with
 * every selected note. Reads only what RGNotas already keeps; nothing is asked of the SEFAZ.
 */
@Injectable()
export class PurchaseNotesZipService {
  private readonly logger = new Logger(PurchaseNotesZipService.name);

  constructor(private readonly repository: PurchaseNotesRepository) {}

  async open(
    scope: NoteScope,
    request: ZipRequest,
  ): Promise<{
    fileName: string;
    stream: Readable;
    notes: number;
    xmls: number;
  }> {
    const selection = parseSelection(request);
    const notes = await this.repository.select(
      scope,
      selection,
      ZIP_MAX_NOTES + 1,
    );
    if (notes.length > ZIP_MAX_NOTES)
      throw new UnprocessableEntityException({
        code: 'PURCHASE_NOTES_ZIP_TOO_LARGE',
        message: `O período tem mais de ${ZIP_MAX_NOTES} notas; escolha um período menor`,
      });
    if (notes.length === 0)
      throw new NotFoundException({
        code: 'PURCHASE_NOTES_ZIP_EMPTY',
        message: 'Nenhuma nota de compra nesta seleção',
      });
    const archive = archiver('zip', { zlib: { level: 6 } });
    void this.fill(archive, scope, notes).catch((error: unknown) => {
      this.logger.error({
        event: 'purchase_notes_zip_failed',
        tenantId: scope.tenantId,
        companyId: scope.companyId,
        error: error instanceof Error ? error.message : String(error),
      });
      // A cut ZIP without resumo.csv is how an incomplete download shows.
      archive.destroy(error instanceof Error ? error : new Error('failed'));
    });
    const name =
      'ids' in selection
        ? `notas-de-compra-${notes.length}.zip`
        : `notas-de-compra-${request.from}-a-${request.to}.zip`;
    return {
      fileName: name,
      stream: archive,
      notes: notes.length,
      xmls: notes.filter((note) => note.hasFullXml).length,
    };
  }

  private async add(
    archive: archiver.Archiver,
    name: string,
    content: string,
  ): Promise<void> {
    const written = once(archive, 'entry');
    archive.append(Buffer.from(content, 'utf8'), { name });
    // One entry at a time keeps memory flat when the person downloads slowly.
    await written;
  }

  private async fill(
    archive: archiver.Archiver,
    scope: NoteScope,
    notes: PurchaseNote[],
  ): Promise<void> {
    for (const note of notes) {
      if (!note.hasFullXml) continue;
      const xml = await this.repository.fullXml(scope, note.id);
      if (xml)
        await this.add(archive, `xml/${note.accessKey}-procNFe.xml`, xml);
    }
    // Last on purpose: a ZIP without resumo.csv is an incomplete ZIP.
    await this.add(archive, 'resumo.csv', summaryCsv(notes));
    await archive.finalize();
  }
}
