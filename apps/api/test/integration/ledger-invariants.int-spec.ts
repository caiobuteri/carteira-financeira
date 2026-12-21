import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ReverseTransferUseCase } from '../../src/modules/wallet/application/use-cases/reverse-transfer.use-case.js';
import { TransferUseCase } from '../../src/modules/wallet/application/use-cases/transfer.use-case.js';
import { PrismaService } from '../../src/shared/infrastructure/database/prisma.service.js';
import { createUser, type TestUser } from '../support/factories.js';
import { createTestApp } from '../support/test-app.js';

/**
 * O banco é a última linha de defesa: mesmo um bug na aplicação (ou um UPDATE manual)
 * não consegue deixar o ledger inconsistente. Estes testes escrevem direto no banco,
 * por fora dos casos de uso, e esperam a recusa do próprio PostgreSQL.
 */
describe('Invariantes do ledger garantidas pelo banco', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let alice: TestUser;
  let bob: TestUser;
  let transferId: string;

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    alice = await createUser(app, 'Alice');
    bob = await createUser(app, 'Bob');
    const { transaction } = await app.get(TransferUseCase).execute({
      senderId: alice.id,
      recipientKey: bob.email,
      amountCents: 1_000,
    });
    transferId = transaction.id;
  });

  afterAll(async () => {
    await app?.close();
  });

  it('lançamentos são append-only: UPDATE e DELETE são recusados', async () => {
    const entry = await prisma.ledgerEntry.findFirstOrThrow({ where: { transactionId: transferId } });

    await expect(
      prisma.$executeRaw`UPDATE ledger_entries SET amount = amount + 1 WHERE id = ${entry.id}`,
    ).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRaw`DELETE FROM ledger_entries WHERE id = ${entry.id}`).rejects.toThrow(
      /append-only/,
    );
  });

  it('partida dobrada: uma operação cujos lançamentos não somam zero não é confirmada', async () => {
    const id = randomUUID();

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          INSERT INTO ledger_transactions
            (id, type, status, amount, source_wallet_id, destination_wallet_id, initiated_by_id)
          VALUES (${id}::uuid, 'TRANSFER', 'COMPLETED', 500,
                  ${alice.walletId}::uuid, ${bob.walletId}::uuid, ${alice.id}::uuid)`;
        // Só o crédito, sem o débito correspondente: dinheiro surgindo do nada.
        await tx.$executeRaw`
          INSERT INTO ledger_entries (transaction_id, wallet_id, amount)
          VALUES (${id}::uuid, ${bob.walletId}::uuid, 500)`;
      }),
    ).rejects.toThrow(/unbalanced/);

    expect(await prisma.ledgerTransaction.count({ where: { id } })).toBe(0);
  });

  it('saldo de carteira de usuário nunca fica negativo', async () => {
    await expect(
      prisma.$executeRaw`UPDATE wallets SET balance = -1 WHERE id = ${alice.walletId}::uuid`,
    ).rejects.toThrow(/wallets_kind_consistency_chk/);
  });

  it('uma operação registrada não muda: só a transição COMPLETED → REVERSED é aceita', async () => {
    await expect(
      prisma.$executeRaw`UPDATE ledger_transactions SET amount = 1 WHERE id = ${transferId}::uuid`,
    ).rejects.toThrow(/only the status/);
    await expect(
      prisma.$executeRaw`DELETE FROM ledger_transactions WHERE id = ${transferId}::uuid`,
    ).rejects.toThrow(/cannot be deleted/);

    await app.get(ReverseTransferUseCase).execute({ requesterId: alice.id, transactionId: transferId });

    await expect(
      prisma.$executeRaw`
        UPDATE ledger_transactions SET status = 'COMPLETED', reversed_at = NULL
        WHERE id = ${transferId}::uuid`,
    ).rejects.toThrow(/invalid status transition/);
  });

  it('uma operação só pode ser estornada uma vez, mesmo por fora da aplicação', async () => {
    // A aplicação já recusa (lock + status), mas o UNIQUE em reverses_id garante no banco.
    await expect(
      prisma.$executeRaw`
        INSERT INTO ledger_transactions
          (id, type, status, amount, source_wallet_id, destination_wallet_id, initiated_by_id, reverses_id)
        VALUES (${randomUUID()}::uuid, 'REVERSAL', 'COMPLETED', 1000,
                ${bob.walletId}::uuid, ${alice.walletId}::uuid, ${alice.id}::uuid, ${transferId}::uuid)`,
    ).rejects.toThrow(/reverses_id/);
  });

  it('o CPF não é gravado em claro: só o texto cifrado e um blind index', async () => {
    const [row] = await prisma.$queryRaw<{ cpf_encrypted: string; cpf_hash: string }[]>`
      SELECT cpf_encrypted, cpf_hash FROM users WHERE id = ${alice.id}::uuid`;

    expect(row?.cpf_encrypted).not.toContain(alice.cpf);
    expect(row?.cpf_encrypted).not.toContain(alice.cpf.slice(0, 9));
    expect(row?.cpf_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.cpf_hash).not.toContain(alice.cpf);
  });
});
