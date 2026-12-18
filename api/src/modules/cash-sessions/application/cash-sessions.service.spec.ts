import { ConflictException, NotFoundException } from '@nestjs/common';
import type { AuthUserService } from '@/modules/auth/application/auth-user.service';
import {
  CashSessionAlreadyOpenError,
  type CashSession,
} from '../domain/cash-session';
import { CashSessionsService } from './cash-sessions.service';

const scope = { tenantId: 't1', environment: 'test' as const };
const actor = { authUserId: 'u1' };

const session = (over: Partial<CashSession> = {}): CashSession => ({
  id: 's1',
  companyId: 'c1',
  operatorId: 'u1',
  operatorName: 'Ana',
  openedAt: '2026-12-18T12:00:00.000Z',
  openingFloat: '100.00',
  closedAt: null,
  closedByName: null,
  countedCash: null,
  expectedCash: null,
  note: null,
  ...over,
});

function setup() {
  const repo = {
    companyBelongs: jest.fn().mockResolvedValue(true),
    open: jest.fn().mockResolvedValue(session()),
    current: jest.fn().mockResolvedValue(null),
    find: jest.fn().mockResolvedValue(session()),
    list: jest.fn().mockResolvedValue([]),
    movements: jest.fn().mockResolvedValue([
      {
        id: 'm1',
        kind: 'withdrawal',
        amount: '40.00',
        note: null,
        userName: 'Ana',
        createdAt: '2026-12-18T13:00:00.000Z',
      },
    ]),
    addMovement: jest.fn(),
    attachNote: jest.fn().mockResolvedValue(true),
    notes: jest.fn().mockResolvedValue([
      {
        status: 'authorized',
        total: '30.00',
        number: 1,
        payment: {
          payments: [{ tPag: '01', amount: '50.00' }],
          change: '20.00',
        },
      },
    ]),
    close: jest.fn(),
  };
  const users = {
    findById: jest
      .fn()
      .mockResolvedValue({ name: ' Ana Lima ', email: 'a@x.com' }),
  };
  const service = new CashSessionsService(
    repo,
    users as unknown as AuthUserService,
  );
  return { repo, users, service };
}

describe('CashSessionsService', () => {
  it('opens with the name of the person and shows what is expected', async () => {
    const { repo, service } = setup();
    const detail = await service.open(scope, actor, 'c1', '100.00');
    expect(repo.open).toHaveBeenCalledWith(scope, {
      companyId: 'c1',
      operatorId: 'u1',
      operatorName: 'Ana Lima',
      openingFloat: '100.00',
    });
    // 100 float + 30 cash kept (50 − 20 change) − 40 withdrawal.
    expect(detail.totals.expectedCash).toBe('90.00');
    expect(detail.difference).toBeNull();
  });

  it('uses the e-mail when the person has no name', async () => {
    const { repo, users, service } = setup();
    users.findById.mockResolvedValue({ name: '', email: 'a@x.com' });
    await service.open(scope, actor, 'c1', '0.00');
    expect(repo.open).toHaveBeenCalledWith(
      scope,
      expect.objectContaining({ operatorName: 'a@x.com' }),
    );
  });

  it('refuses a second open register', async () => {
    const { repo, service } = setup();
    repo.open.mockRejectedValue(new CashSessionAlreadyOpenError());
    await expect(
      service.open(scope, actor, 'c1', '1.00'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses a company of another workspace', async () => {
    const { repo, service } = setup();
    repo.companyBelongs.mockResolvedValue(false);
    await expect(service.list(scope, 'c9')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('closes fixing the expected cash and the difference', async () => {
    const { repo, service } = setup();
    repo.close.mockImplementation(
      async (
        _s: unknown,
        _id: string,
        input: {
          countedCash: string;
          expectedCash: string;
          closedByName: string;
        },
      ) =>
        session({
          closedAt: '2026-12-18T20:00:00.000Z',
          countedCash: input.countedCash,
          expectedCash: input.expectedCash,
          closedByName: input.closedByName,
        }),
    );
    const detail = await service.close(scope, actor, 'c1', 's1', {
      countedCash: '85.00',
      note: null,
    });
    expect(repo.close).toHaveBeenCalledWith(scope, 's1', {
      countedCash: '85.00',
      expectedCash: '90.00',
      closedByName: 'Ana Lima',
      note: null,
    });
    expect(detail.difference).toBe('-5.00');
  });

  it('refuses movements, notes and closing on a closed register', async () => {
    const { repo, service } = setup();
    repo.addMovement.mockResolvedValue(null);
    await expect(
      service.move(scope, actor, 'c1', 's1', {
        kind: 'supply',
        amount: '10.00',
        note: null,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    repo.find.mockResolvedValue(session({ closedAt: '2026-12-18T20:00:00Z' }));
    await expect(
      service.attach(scope, 'c1', 's1', 'n1'),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.close(scope, actor, 'c1', 's1', {
        countedCash: '1.00',
        note: null,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('says when the NFC-e is not of the company', async () => {
    const { repo, service } = setup();
    repo.attachNote.mockResolvedValue(false);
    await expect(
      service.attach(scope, 'c1', 's1', 'n1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
