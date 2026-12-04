import { PlatformCommunicationService } from './platform-communication.service';

describe('PlatformCommunicationService', () => {
  const row = (over: object = {}) => ({
    id: 1,
    bannerMessage: 'Aviso',
    bannerLevel: 'warning',
    bannerUntil: null,
    maintenanceEnabled: false,
    maintenanceMessage: null,
    updatedAt: new Date('2026-12-01T00:00:00Z'),
    updatedByEmail: 'admin@example.com',
    ...over,
  });

  async function serviceWith(found: object | null | Error) {
    const rows = {
      findOne: jest.fn(async () => {
        if (found instanceof Error) throw found;
        return found;
      }),
      upsert: jest.fn(async (_values: object, _keys: string[]) => undefined),
    };
    const service = new PlatformCommunicationService(rows as never);
    await service.refresh();
    return { service, rows };
  }

  it('shows the banner while it lasts and hides it after `until`', async () => {
    const { service } = await serviceWith(
      row({ bannerUntil: new Date('2026-12-05T00:00:00Z') }),
    );
    expect(service.status(new Date('2026-12-04T00:00:00Z')).banner).toEqual({
      message: 'Aviso',
      level: 'warning',
    });
    expect(service.status(new Date('2026-12-06T00:00:00Z')).banner).toBeNull();
  });

  it('without a row there is no banner and no maintenance', async () => {
    const { service } = await serviceWith(null);
    expect(service.status()).toEqual({
      banner: null,
      maintenance: { enabled: false, message: null },
    });
  });

  it('a failed read keeps the last value', async () => {
    const { service, rows } = await serviceWith(
      row({ maintenanceEnabled: true, maintenanceMessage: 'Já volto' }),
    );
    rows.findOne.mockRejectedValueOnce(new Error('db down'));
    await service.refresh();
    expect(service.maintenance()).toEqual({
      enabled: true,
      message: 'Já volto',
    });
  });

  it('saves only the parts sent, with who changed it, and reloads', async () => {
    const { service, rows } = await serviceWith(null);
    await service.save(
      { maintenance: { enabled: true, message: null } },
      'admin@example.com',
    );
    expect(rows.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 1,
        maintenanceEnabled: true,
        maintenanceMessage: null,
        updatedByEmail: 'admin@example.com',
      }),
      ['id'],
    );
    expect(rows.upsert.mock.calls[0][0]).not.toHaveProperty('bannerMessage');
    expect(rows.findOne).toHaveBeenCalledTimes(2);
  });
});
