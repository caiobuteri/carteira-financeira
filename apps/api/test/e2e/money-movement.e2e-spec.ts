import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiClient, formatCpf, type Session } from '../support/api-client.js';
import { createTestApp } from '../support/test-app.js';

interface StatementItem {
  type: string;
  direction: string;
  amountCents: number;
  balanceAfterCents: number;
}

const summary = (items: StatementItem[]) =>
  items.map((item) => [item.type, item.direction, item.amountCents, item.balanceAfterCents]);

describe('Depósito, transferência, extrato e estorno (E2E)', () => {
  let app: NestExpressApplication;
  let api: ApiClient;

  beforeAll(async () => {
    app = await createTestApp();
    api = await ApiClient.listen(app);
  });

  afterAll(async () => {
    await app?.close();
  });

  const transfer = (from: Session, to: Session, amountCents: number, description?: string) =>
    api.post(from, '/api/v1/transfers', { recipient: to.credentials.email, amountCents, description });

  describe('depósito', () => {
    it('credita a carteira e devolve a transação e o saldo novo', async () => {
      const maria = await api.newSession('Maria');

      const response = await api.post(maria, '/api/v1/deposits', { amountCents: 5_000 }).expect(201);

      expect(response.body).toEqual({
        transaction: {
          id: expect.any(String),
          type: 'DEPOSIT',
          status: 'COMPLETED',
          direction: 'credit',
          amountCents: 5_000,
          description: null,
          counterparty: null,
          reversesId: null,
          reversedAt: null,
          createdAt: expect.any(String),
        },
        balanceCents: 15_000,
      });
      expect(await api.balanceOf(maria)).toBe(15_000);
    });

    it('valor malformado é barrado na borda (400); acima do limite, pela regra de negócio (422)', async () => {
      const maria = await api.newSession();

      for (const amountCents of [0, -100, 10.5, '100', null, Number.MAX_SAFE_INTEGER + 2]) {
        const response = await api.post(maria, '/api/v1/deposits', { amountCents }).expect(400);
        expect(response.body.errors[0].field, `amountCents=${String(amountCents)}`).toBe('amountCents');
      }
      const tooMuch = await api.post(maria, '/api/v1/deposits', { amountCents: 1_000_001 }).expect(422);
      expect(tooMuch.body.code).toBe('amount-limit-exceeded');

      expect(await api.balanceOf(maria)).toBe(10_000);
    });
  });

  describe('transferência', () => {
    it('para e-mail ou CPF, com ou sem pontuação, como uma chave Pix', async () => {
      const alice = await api.newSession('Alice');
      const bob = await api.newSession('Bob');

      const byEmail = await transfer(alice, bob, 1_500, 'Almoço').expect(201);
      expect(byEmail.body).toMatchObject({
        transaction: {
          type: 'TRANSFER',
          status: 'COMPLETED',
          direction: 'debit',
          amountCents: 1_500,
          description: 'Almoço',
          counterparty: { name: 'Bob' },
        },
        balanceCents: 8_500,
      });
      await api
        .post(alice, '/api/v1/transfers', { recipient: formatCpf(bob.credentials.cpf), amountCents: 500 })
        .expect(201);
      await api
        .post(alice, '/api/v1/transfers', { recipient: bob.credentials.cpf, amountCents: 500 })
        .expect(201);

      expect(await api.balanceOf(alice)).toBe(7_500);
      expect(await api.balanceOf(bob)).toBe(12_500);
    });

    it('saldo insuficiente, para si mesmo ou destinatário inexistente: 422 e nenhum efeito', async () => {
      const alice = await api.newSession('Alice');
      const bob = await api.newSession('Bob');

      const cases = [
        [{ recipient: bob.credentials.email, amountCents: 10_001 }, 'insufficient-funds'],
        [{ recipient: alice.credentials.email, amountCents: 100 }, 'self-transfer'],
        [{ recipient: 'ninguem.aqui@example.com', amountCents: 100 }, 'recipient-not-found'],
      ] as const;
      for (const [body, code] of cases) {
        const response = await api.post(alice, '/api/v1/transfers', body).expect(422);
        expect(response.body.code).toBe(code);
      }

      expect(await api.balanceOf(alice)).toBe(10_000);
      expect(await api.balanceOf(bob)).toBe(10_000);
    });

    it('o remetente vem sempre do token: um campo de remetente no corpo é recusado', async () => {
      const alice = await api.newSession('Alice');
      const bob = await api.newSession('Bob');

      // Bob tenta transferir o dinheiro da Alice para si mesmo.
      await api
        .post(bob, '/api/v1/transfers', {
          recipient: bob.credentials.email,
          amountCents: 100,
          senderId: alice.id,
        })
        .expect(400);

      expect(await api.balanceOf(alice)).toBe(10_000);
    });
  });

  describe('consultas', () => {
    it('extrato: mais recentes primeiro, paginado por cursor, com o saldo após cada lançamento', async () => {
      const alice = await api.newSession('Alice');
      const bob = await api.newSession('Bob');
      for (const amountCents of [100, 200, 300]) await transfer(alice, bob, amountCents).expect(201);

      const first = await api.get(alice, '/api/v1/wallet/statement?limit=2').expect(200);
      expect(summary(first.body.items)).toEqual([
        ['TRANSFER', 'debit', 300, 9_400],
        ['TRANSFER', 'debit', 200, 9_700],
      ]);
      expect(first.body.nextCursor).toEqual(expect.any(String));

      const second = await api
        .get(alice, `/api/v1/wallet/statement?limit=2&cursor=${first.body.nextCursor as string}`)
        .expect(200);
      expect(summary(second.body.items)).toEqual([
        ['TRANSFER', 'debit', 100, 9_900],
        ['SIGNUP_BONUS', 'credit', 10_000, 10_000],
      ]);
      expect(second.body.nextCursor).toBeNull();

      const invalid = await api.get(alice, '/api/v1/wallet/statement?cursor=nao-e-um-cursor').expect(400);
      expect(invalid.body.code).toBe('invalid-cursor');
    });

    it('detalhe de transação: visível para os participantes; para os outros, ela "não existe" (404)', async () => {
      const alice = await api.newSession('Alice');
      const bob = await api.newSession('Bob');
      const eve = await api.newSession('Eve');
      const { body } = await transfer(alice, bob, 700).expect(201);
      const id = body.transaction.id as string;

      const asSender = await api.get(alice, `/api/v1/transactions/${id}`).expect(200);
      expect(asSender.body).toMatchObject({ id, direction: 'debit', counterparty: { name: 'Bob' } });
      const asRecipient = await api.get(bob, `/api/v1/transactions/${id}`).expect(200);
      expect(asRecipient.body).toMatchObject({ id, direction: 'credit', counterparty: { name: 'Alice' } });

      const asOutsider = await api.get(eve, `/api/v1/transactions/${id}`).expect(404);
      expect(asOutsider.body.code).toBe('transaction-not-found');
      await api.get(eve, '/api/v1/transactions/nao-e-um-uuid').expect(400);
    });
  });

  describe('estorno', () => {
    it('o remetente estorna: o valor volta, a original fica REVERSED e um segundo pedido dá 409', async () => {
      const alice = await api.newSession('Alice');
      const bob = await api.newSession('Bob');
      const { body } = await transfer(alice, bob, 2_000).expect(201);
      const id = body.transaction.id as string;

      const reversal = await api.post(alice, `/api/v1/transfers/${id}/reversal`).expect(201);
      expect(reversal.body).toMatchObject({
        transaction: {
          type: 'REVERSAL',
          status: 'COMPLETED',
          direction: 'credit',
          amountCents: 2_000,
          reversesId: id,
        },
        balanceCents: 10_000,
      });
      expect(await api.balanceOf(bob)).toBe(10_000);

      const original = await api.get(alice, `/api/v1/transactions/${id}`).expect(200);
      expect(original.body).toMatchObject({ status: 'REVERSED', reversedAt: expect.any(String) });

      const again = await api.post(alice, `/api/v1/transfers/${id}/reversal`).expect(409);
      expect(again.body.code).toBe('transaction-already-reversed');
    });

    it('só o remetente pode pedir: o destinatário recebe 403 e quem não participa, 404', async () => {
      const alice = await api.newSession('Alice');
      const bob = await api.newSession('Bob');
      const eve = await api.newSession('Eve');
      const { body } = await transfer(alice, bob, 1_000).expect(201);
      const id = body.transaction.id as string;

      const byRecipient = await api.post(bob, `/api/v1/transfers/${id}/reversal`).expect(403);
      expect(byRecipient.body.code).toBe('reversal-forbidden');
      const byOutsider = await api.post(eve, `/api/v1/transfers/${id}/reversal`).expect(404);
      expect(byOutsider.body.code).toBe('transaction-not-found');

      expect(await api.balanceOf(bob)).toBe(11_000);
    });

    it('se o destinatário já gastou o valor, o estorno é recusado (422) e nada muda', async () => {
      const alice = await api.newSession('Alice');
      const bob = await api.newSession('Bob');
      const carol = await api.newSession('Carol');
      const { body } = await transfer(alice, bob, 5_000).expect(201);
      await transfer(bob, carol, 15_000).expect(201);

      const response = await api
        .post(alice, `/api/v1/transfers/${body.transaction.id as string}/reversal`)
        .expect(422);

      expect(response.body.code).toBe('reversal-insufficient-funds');
      expect(await api.balanceOf(alice)).toBe(5_000);
      expect(await api.balanceOf(bob)).toBe(0);
      expect(await api.balanceOf(carol)).toBe(25_000);
    });

    it('fora da janela de estorno: 422', async () => {
      // Janela de 0 dias: qualquer estorno já chega atrasado.
      const strict = await createTestApp({ REVERSAL_WINDOW_DAYS: '0' });
      try {
        const client = await ApiClient.listen(strict);
        const alice = await client.newSession('Alice');
        const bob = await client.newSession('Bob');
        const { body } = await client
          .post(alice, '/api/v1/transfers', { recipient: bob.credentials.email, amountCents: 100 })
          .expect(201);

        const response = await client
          .post(alice, `/api/v1/transfers/${body.transaction.id as string}/reversal`)
          .expect(422);
        expect(response.body.code).toBe('reversal-window-expired');
      } finally {
        await strict.close();
      }
    });
  });
});
