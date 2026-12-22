import {
  channelForAccessKey,
  channelForIssuer,
  ISSNET_HOMOLOGATION_URL,
  ISSNET_MUNICIPALITIES,
  issnetProductionUrl,
  parseIssnetUrlOverrides,
} from './issnet-municipalities';

const GOIANIA = '5208707';
const ANAPOLIS = '5201108';
const SAO_PAULO = '3550308';

/** City (7) + generator (1) + rest of a 50-digit access key. */
const key = (city: string, generator: '1' | '2') =>
  `${city}${generator}211222333000181${'0'.repeat(27)}`;

describe('ISSNet cities', () => {
  it('knows Goiânia and Anápolis by their IBGE codes', () => {
    expect(ISSNET_MUNICIPALITIES[GOIANIA].name).toBe('Goiânia');
    expect(ISSNET_MUNICIPALITIES[ANAPOLIS].name).toBe('Anápolis');
  });

  describe('channelForIssuer', () => {
    it('sends Goiânia and Anápolis outside the Simples to the city web service', () => {
      expect(channelForIssuer(GOIANIA, 1)).toBe('issnet');
      expect(channelForIssuer(ANAPOLIS, 1)).toBe('issnet');
    });

    it('keeps MEI and Simples Nacional of those cities on the Sefin (Emissor Nacional)', () => {
      expect(channelForIssuer(GOIANIA, 2)).toBe('national');
      expect(channelForIssuer(GOIANIA, 3)).toBe('national');
      expect(channelForIssuer(ANAPOLIS, 2)).toBe('national');
      expect(channelForIssuer(ANAPOLIS, 3)).toBe('national');
    });

    it('keeps every other city on the Sefin', () => {
      expect(channelForIssuer(SAO_PAULO, 1)).toBe('national');
      expect(channelForIssuer(undefined, 1)).toBe('national');
    });
  });

  describe('channelForAccessKey', () => {
    it('cancels at the city a note its own system generated (8th digit 1)', () => {
      expect(channelForAccessKey(key(GOIANIA, '1'))).toBe('issnet');
      expect(channelForAccessKey(key(ANAPOLIS, '1'))).toBe('issnet');
    });

    it('cancels at the Sefin a note the Sefin generated (8th digit 2)', () => {
      expect(channelForAccessKey(key(GOIANIA, '2'))).toBe('national');
    });

    it('cancels at the Sefin the notes of other cities and odd keys', () => {
      expect(channelForAccessKey(key(SAO_PAULO, '1'))).toBe('national');
      expect(channelForAccessKey('5208707')).toBe('national');
      expect(channelForAccessKey(undefined)).toBe('national');
    });
  });

  describe('addresses', () => {
    it('builds the production address from the city slug', () => {
      expect(issnetProductionUrl(ISSNET_MUNICIPALITIES[GOIANIA])).toBe(
        'https://nfse.issnetonline.com.br/wsnfsenacional/goiania/nfse.asmx',
      );
      expect(issnetProductionUrl(ISSNET_MUNICIPALITIES[ANAPOLIS])).toBe(
        'https://nfse.issnetonline.com.br/wsnfsenacional/anapolis/nfse.asmx',
      );
    });

    it('shares one homologation address', () => {
      expect(ISSNET_HOMOLOGATION_URL).toBe(
        'https://nfse.issnetonline.com.br/wsnfsenacional/homologacao/nfse.asmx',
      );
    });

    it('takes a corrected address from NFSE_ISSNET_URLS', () => {
      const overrides = parseIssnetUrlOverrides(
        JSON.stringify({ [ANAPOLIS]: 'https://example.gov.br/ws/nfse.asmx' }),
      );
      expect(
        issnetProductionUrl(ISSNET_MUNICIPALITIES[ANAPOLIS], overrides),
      ).toBe('https://example.gov.br/ws/nfse.asmx');
      expect(
        issnetProductionUrl(ISSNET_MUNICIPALITIES[GOIANIA], overrides),
      ).toContain('/goiania/');
    });

    it('ignores overrides that are not https, not a 7-digit code or not JSON', () => {
      expect(parseIssnetUrlOverrides('not json')).toEqual({});
      expect(parseIssnetUrlOverrides('[1]')).toEqual({});
      expect(
        parseIssnetUrlOverrides(
          JSON.stringify({
            [ANAPOLIS]: 'http://insecure.example/ws',
            bad: 'https://example.gov.br/ws',
          }),
        ),
      ).toEqual({});
      expect(parseIssnetUrlOverrides(undefined)).toEqual({});
    });
  });
});
