import { MalformedEventError, type IntegrationEvent } from '../../../shared/application/integration-event.js';
import { WALLET_EVENTS } from '../../wallet/contracts/wallet-events.js';
import { notificationsFor } from './wallet-event-notifications.js';

const ALICE = { userId: '01a28712-685c-7447-b579-2392014dbc3b', name: 'Alice Souza' };
const BOB = { userId: '01a28712-68db-7130-87d3-588f45a4f281', name: 'Bob Lima' };
const TX = '01a28712-6979-757d-91fc-e37b7b4c1608';

function event(type: string, payload: Record<string, unknown>): IntegrationEvent {
  return {
    id: '01a28712-0000-7000-8000-000000000000',
    type,
    occurredAt: '2026-12-18T02:54:20.537Z',
    aggregateType: 'ledger_transaction',
    aggregateId: TX,
    payload,
  };
}

describe('notificationsFor (eventos da carteira → notificações)', () => {
  it('transferência avisa os dois lados, com valor formatado e a mensagem do remetente', () => {
    const drafts = notificationsFor(
      event(WALLET_EVENTS.TRANSFER_COMPLETED, {
        transactionId: TX,
        amountCents: 2550,
        description: 'Pizza',
        sender: ALICE,
        recipient: BOB,
      }),
    );

    expect(drafts).toEqual([
      {
        userId: ALICE.userId,
        type: 'TRANSFER_SENT',
        title: 'Transferência enviada',
        message: 'Você enviou R$ 25,50 para Bob Lima.',
      },
      {
        userId: BOB.userId,
        type: 'TRANSFER_RECEIVED',
        title: 'Transferência recebida',
        message: 'Você recebeu R$ 25,50 de Alice Souza. Mensagem: "Pizza"',
      },
    ]);
  });

  it('estorno avisa quem recebe o dinheiro de volta e quem o devolve', () => {
    const drafts = notificationsFor(
      event(WALLET_EVENTS.TRANSFER_REVERSED, {
        reversalId: TX,
        originalTransactionId: TX,
        amountCents: 123456,
        sender: ALICE,
        recipient: BOB,
      }),
    );

    expect(drafts.map((draft) => [draft.userId, draft.type])).toEqual([
      [ALICE.userId, 'REVERSAL_COMPLETED'],
      [BOB.userId, 'TRANSFER_REVERSED'],
    ]);
    expect(drafts[1]?.message).toContain('R$ 1.234,56');
  });

  it('tipo de evento desconhecido não gera notificação (e não é erro)', () => {
    expect(notificationsFor(event('wallet.something.new', {}))).toEqual([]);
  });

  it('payload fora do contrato é malformado (vai para a DLQ, sem retry)', () => {
    expect(() =>
      notificationsFor(event(WALLET_EVENTS.DEPOSIT_COMPLETED, { userId: 'x', amountCents: -1 })),
    ).toThrow(MalformedEventError);
  });
});
