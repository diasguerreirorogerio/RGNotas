import type {
  FiscalProvider,
  ICancelPayload,
  IIssuePayload,
} from '../nfse-fiscal-provider';
import {
  MunicipalRoutingProvider,
  parseIssnetMode,
  type IssnetMode,
} from './municipal-routing.provider';

const provider = (): jest.Mocked<FiscalProvider> => ({
  issue: jest.fn().mockResolvedValue({ success: true }),
  queryByAccessKey: jest.fn().mockResolvedValue({ status: 'not_found' }),
  queryByDps: jest.fn().mockResolvedValue({ status: 'not_found' }),
  retrievePdf: jest.fn().mockResolvedValue(Buffer.alloc(0)),
  cancel: jest.fn().mockResolvedValue({ status: 'cancelled' }),
});

const issuer = (
  codMunicipio: string,
  opSimpNac: number,
  environment: 'test' | 'live' = 'live',
): IIssuePayload => ({
  pfxBuffer: Buffer.alloc(0),
  p12Password: '',
  environment,
  serie: '1',
  emitente: {
    cnpj: '11222333000181',
    codMunicipio,
    regime: { opSimpNac, regApTribSN: 1, regEspTrib: 0 },
  },
  servico: { cTribNac: '010101', descricao: 'x' },
  valores: { vServ: 1 },
});

const cancelOf = (accessKey: string): ICancelPayload => ({
  invoiceId: 'i',
  tenantId: 't',
  accessKey,
  environment: 'live',
  pfxBuffer: Buffer.alloc(0),
  p12Password: '',
  emitenteCnpj: '11222333000181',
  reason: 'other',
  description: 'Cancelamento de teste da nota',
});

function setup(mode: IssnetMode) {
  const national = provider();
  const issnet = provider();
  return {
    national,
    issnet,
    router: new MunicipalRoutingProvider(national, issnet, mode),
  };
}

describe('parseIssnetMode', () => {
  it('is off unless set to test or on', () => {
    expect(parseIssnetMode(undefined)).toBe('off');
    expect(parseIssnetMode('yes')).toBe('off');
    expect(parseIssnetMode(' TEST ')).toBe('test');
    expect(parseIssnetMode('on')).toBe('on');
  });
});

describe('MunicipalRoutingProvider', () => {
  it('issues Goiânia and Anápolis outside the Simples at the city when on', async () => {
    const { router, national, issnet } = setup('on');
    await router.issue(issuer('5208707', 1));
    await router.issue(issuer('5201108', 1, 'test'));
    expect(issnet.issue).toHaveBeenCalledTimes(2);
    expect(national.issue).not.toHaveBeenCalled();
  });

  it('keeps MEI, Simples and other cities on the Sefin', async () => {
    const { router, national, issnet } = setup('on');
    await router.issue(issuer('5208707', 2));
    await router.issue(issuer('5201108', 3));
    await router.issue(issuer('3550308', 1));
    expect(national.issue).toHaveBeenCalledTimes(3);
    expect(issnet.issue).not.toHaveBeenCalled();
  });

  it('sends only test invoices to the city in test mode', async () => {
    const { router, national, issnet } = setup('test');
    await router.issue(issuer('5208707', 1, 'test'));
    await router.issue(issuer('5208707', 1, 'live'));
    expect(issnet.issue).toHaveBeenCalledTimes(1);
    expect(national.issue).toHaveBeenCalledTimes(1);
    expect(national.issue.mock.calls[0][0].environment).toBe('live');
  });

  it('looks up a DPS where the invoice was sent', async () => {
    const { router, national, issnet } = setup('on');
    await router.queryByDps('DPS1', issuer('5208707', 1));
    await router.queryByDps('DPS2', issuer('5208707', 3));
    expect(issnet.queryByDps).toHaveBeenCalledWith('DPS1', expect.anything());
    expect(national.queryByDps).toHaveBeenCalledWith('DPS2', expect.anything());
  });

  it('cancels by the note: the city for its own notes, the Sefin for the rest', async () => {
    const { router, national, issnet } = setup('on');
    const cityNote = `52087071211222333000181${'0'.repeat(27)}`;
    const sefinNote = `52087072211222333000181${'0'.repeat(27)}`;
    await router.cancel(cancelOf(cityNote));
    await router.cancel(cancelOf(sefinNote));
    expect(issnet.cancel.mock.calls[0][0].accessKey).toBe(cityNote);
    expect(national.cancel.mock.calls[0][0].accessKey).toBe(sefinNote);
  });

  it('still cancels a city note at the city in test mode', async () => {
    const { router, issnet } = setup('test');
    await router.cancel(cancelOf(`52011081211222333000181${'0'.repeat(27)}`));
    expect(issnet.cancel).toHaveBeenCalledTimes(1);
  });
});
