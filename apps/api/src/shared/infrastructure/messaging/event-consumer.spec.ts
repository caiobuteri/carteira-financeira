import { MalformedEventError } from '../../application/integration-event.js';
import { decodeEnvelope } from './event-consumer.js';

const valid = {
  id: '01a28712-6979-757d-91fc-e37b7b4c1608',
  type: 'wallet.transfer.completed',
  occurredAt: '2026-12-18T02:54:20.537Z',
  aggregateType: 'ledger_transaction',
  aggregateId: '01a28712-6979-757d-91fc-e37b7b4c1608',
  payload: { amountCents: 100 },
};

const encode = (value: unknown) => Buffer.from(JSON.stringify(value));

describe('decodeEnvelope', () => {
  it('aceita um envelope válido', () => {
    expect(decodeEnvelope(encode(valid))).toEqual(valid);
  });

  it.each([
    ['corpo que não é JSON', Buffer.from('{oops')],
    ['id que não é UUID', encode({ ...valid, id: '42' })],
    ['sem payload', encode({ ...valid, payload: undefined })],
    ['data inválida', encode({ ...valid, occurredAt: 'ontem' })],
  ])('rejeita %s como malformado', (_case, content) => {
    expect(() => decodeEnvelope(content)).toThrow(MalformedEventError);
  });
});
