import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ReverseTransferUseCase } from '../../src/modules/wallet/application/use-cases/reverse-transfer.use-case.js';
import { TransferUseCase } from '../../src/modules/wallet/application/use-cases/transfer.use-case.js';
import { DomainError } from '../../src/shared/domain/domain-error.js';
import { PrismaService } from '../../src/shared/infrastructure/database/prisma.service.js';
import { createUser } from '../support/factories.js';
import { balanceOf, expectLedgerConsistent } from '../support/ledger.js';
import { createTestApp } from '../support/test-app.js';

/** Código de erro de domínio de cada operação recusada (falha inesperada quebra o teste). */
function rejectionCodes(results: PromiseSettledResult<unknown>[]): string[] {
  return results.flatMap((result) => {
    if (result.status === 'fulfilled') return [];
    if (result.reason instanceof DomainError) return [result.reason.code];
    throw result.reason;
  });
}

const succeeded = (results: PromiseSettledResult<unknown>[]) =>
  results.filter((result) => result.status === 'fulfilled').length;

describe('Concorrência no ledger (PostgreSQL real)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let transfer: TransferUseCase;
  let reverse: ReverseTransferUseCase;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    transfer = app.get(TransferUseCase);
    reverse = app.get(ReverseTransferUseCase);
  });

  afterAll(async () => {
    await app?.close();
  });

  afterEach(async () => {
    await expectLedgerConsistent(prisma);
  });

  it('gasto duplo: 10 transferências simultâneas de R$ 30 com saldo de R$ 100, exatamente 3 passam', async () => {
    const alice = await createUser(app, 'Alice');
    const bob = await createUser(app, 'Bob');

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        transfer.execute({ senderId: alice.id, recipientKey: bob.email, amountCents: 3_000 }),
      ),
    );

    expect(succeeded(results)).toBe(3);
    expect(rejectionCodes(results)).toEqual(Array<string>(7).fill('insufficient-funds'));
    expect(await balanceOf(prisma, alice.id)).toBe(1_000n);
    expect(await balanceOf(prisma, bob.id)).toBe(19_000n);
  });

  it('transferências cruzadas A→B e B→A em paralelo: nenhum deadlock e nenhuma transação repetida', async () => {
    // O retry da Unit of Work é só rede de segurança: com os locks sempre na mesma ordem
    // (ORDER BY id ... FOR UPDATE), nem deadlock nem retry deveriam acontecer.
    const retries = vi.spyOn(Logger.prototype, 'warn');
    const a = await createUser(app, 'Ana');
    const b = await createUser(app, 'Bruno');

    const results = await Promise.allSettled(
      Array.from({ length: 40 }, (_, index) =>
        index % 2 === 0
          ? transfer.execute({ senderId: a.id, recipientKey: b.email, amountCents: 100 })
          : transfer.execute({ senderId: b.id, recipientKey: a.cpf, amountCents: 100 }),
      ),
    );

    expect(rejectionCodes(results)).toEqual([]);
    expect(succeeded(results)).toBe(40);
    expect(await balanceOf(prisma, a.id)).toBe(10_000n);
    expect(await balanceOf(prisma, b.id)).toBe(10_000n);
    expect(retries).not.toHaveBeenCalledWith(expect.anything(), expect.stringContaining('repetindo'));
    retries.mockRestore();
  });

  it('estornos simultâneos da mesma transferência: só um é aplicado', async () => {
    const alice = await createUser(app, 'Alice');
    const bob = await createUser(app, 'Bob');
    const { transaction } = await transfer.execute({
      senderId: alice.id,
      recipientKey: bob.email,
      amountCents: 2_500,
    });

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        reverse.execute({ requesterId: alice.id, transactionId: transaction.id }),
      ),
    );

    expect(succeeded(results)).toBe(1);
    expect(rejectionCodes(results)).toEqual(Array<string>(4).fill('transaction-already-reversed'));
    expect(await balanceOf(prisma, alice.id)).toBe(10_000n);
    expect(await balanceOf(prisma, bob.id)).toBe(10_000n);
  });

  it('estorno disputando com um gasto do destinatário: as duas operações nunca passam juntas', async () => {
    // Repete a corrida algumas vezes: a ordem varia, os invariantes não.
    for (let round = 0; round < 5; round++) {
      const alice = await createUser(app, 'Alice');
      const bob = await createUser(app, 'Bob');
      const carol = await createUser(app, 'Carol');
      const { transaction } = await transfer.execute({
        senderId: alice.id,
        recipientKey: bob.email,
        amountCents: 5_000,
      });

      // Bob tenta gastar tudo (15.000) enquanto Alice pede o estorno dos 5.000.
      const [reversal, spend] = await Promise.allSettled([
        reverse.execute({ requesterId: alice.id, transactionId: transaction.id }),
        transfer.execute({ senderId: bob.id, recipientKey: carol.email, amountCents: 15_000 }),
      ]);

      expect(succeeded([reversal, spend])).toBe(1);
      if (reversal.status === 'fulfilled') {
        expect(rejectionCodes([spend])).toEqual(['insufficient-funds']);
        expect(await balanceOf(prisma, bob.id)).toBe(10_000n);
      } else {
        expect(rejectionCodes([reversal])).toEqual(['reversal-insufficient-funds']);
        expect(await balanceOf(prisma, bob.id)).toBe(0n);
      }
    }
  });
});
