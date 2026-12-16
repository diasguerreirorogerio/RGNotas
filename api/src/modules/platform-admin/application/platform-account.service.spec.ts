import { NotFoundException } from '@nestjs/common';
import { PlatformAccountService } from './platform-account.service';

const actor = {
  authUserId: 'admin-1',
  email: 'admin@example.com',
  ipHash: null,
} as never;

function build(found = true) {
  const since = new Date('2026-12-04T12:00:00Z');
  const suspensions = {
    suspend: jest.fn(async () => found),
    reactivate: jest.fn(async () => found),
    exists: jest.fn(async () => found),
    find: jest.fn(async () => ({ since, reason: 'pagamento contestado' })),
  };
  const audit = {
    insert: jest.fn(async (input: { actorEmail: string }) => ({
      id: 'note-1',
      actorEmail: input.actorEmail,
      createdAt: since,
    })),
  };
  const nfeLive = {
    set: jest.fn(async () => found),
    releasedAt: jest.fn(async () => since),
  };
  return {
    suspensions,
    audit,
    nfeLive,
    service: new PlatformAccountService(
      suspensions as never,
      audit as never,
      nfeLive,
    ),
  };
}

describe('PlatformAccountService', () => {
  it('suspends, answers the date and reason, and audits it', async () => {
    const f = build();
    await expect(
      f.service.suspend(actor, 't1', 'pagamento contestado'),
    ).resolves.toEqual({
      suspendedAt: '2026-12-04T12:00:00.000Z',
      reason: 'pagamento contestado',
    });
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'account_suspended',
        targetTenantId: 't1',
        reason: 'pagamento contestado',
        success: true,
      }),
    );
  });

  it('an unknown account is 404, and the failed attempt is audited', async () => {
    const f = build(false);
    await expect(
      f.service.suspend(actor, 'nope', 'motivo x'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      f.service.reactivate(actor, 'nope', 'motivo x'),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(f.service.addNote(actor, 'nope', 'oi')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'account_suspended',
        success: false,
        payload: { error: 'RESOURCE_NOT_FOUND' },
      }),
    );
  });

  it('reactivates and keeps notes in the audit trail', async () => {
    const f = build();
    await expect(
      f.service.reactivate(actor, 't1', 'regularizado'),
    ).resolves.toEqual({ suspendedAt: null });
    await expect(f.service.addNote(actor, 't1', 'ligou hoje')).resolves.toEqual(
      {
        id: 'note-1',
        authorEmail: 'admin@example.com',
        body: 'ligou hoje',
        createdAt: '2026-12-04T12:00:00.000Z',
      },
    );
    expect(f.audit.insert).toHaveBeenLastCalledWith(
      expect.objectContaining({
        action: 'account_note',
        targetTenantId: 't1',
        reason: 'ligou hoje',
      }),
    );
  });

  it('a deleted account (LGPD) is never reactivated: 409', async () => {
    const f = build();
    f.suspensions.reactivate.mockResolvedValueOnce(false);
    await expect(
      f.service.reactivate(actor, 't1', 'tentar reabrir'),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'ACCOUNT_ALREADY_DELETED' }),
    });
  });

  it('releases NF-e production for the account and audits it', async () => {
    const f = build();
    await expect(
      f.service.setNfeLive(actor, 't1', true, 'homologação concluída'),
    ).resolves.toEqual({ nfeLiveEnabledAt: '2026-12-04T12:00:00.000Z' });
    expect(f.nfeLive.set).toHaveBeenCalledWith('t1', true);
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'nfe_live_released',
        targetTenantId: 't1',
        success: true,
      }),
    );
  });

  it('revoking an unknown account is 404, audited as a failure', async () => {
    const f = build(false);
    await expect(
      f.service.setNfeLive(actor, 'nope', false, 'motivo x'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(f.audit.insert).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'nfe_live_revoked', success: false }),
    );
  });
});
