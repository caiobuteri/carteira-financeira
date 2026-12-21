import { describe, expect, it } from 'vitest';
import { IntentKey, newIdempotencyKey } from './idempotency';

function sequentialKeys() {
  let next = 0;
  return () => `chave-${++next}`;
}

describe('IntentKey', () => {
  it('reenviar os mesmos dados reaproveita a chave (duplo clique, nova tentativa)', () => {
    const intent = new IntentKey(sequentialKeys());

    const first = intent.keyFor({ recipient: 'bob@example.com', amountCents: 2_550 });
    const retry = intent.keyFor({ recipient: 'bob@example.com', amountCents: 2_550 });

    expect(retry).toBe(first);
  });

  it('dados diferentes geram outra chave', () => {
    const intent = new IntentKey(sequentialKeys());

    const first = intent.keyFor({ recipient: 'bob@example.com', amountCents: 2_550 });
    const changed = intent.keyFor({ recipient: 'bob@example.com', amountCents: 3_000 });

    expect(changed).not.toBe(first);
  });

  it('depois do sucesso, reset libera uma chave nova mesmo com os mesmos dados', () => {
    const intent = new IntentKey(sequentialKeys());

    const first = intent.keyFor({ amountCents: 10_000 });
    intent.reset();

    expect(intent.keyFor({ amountCents: 10_000 })).not.toBe(first);
  });
});

describe('newIdempotencyKey', () => {
  it('gera UUIDs v4 distintos, no formato aceito pela API', () => {
    const keys = new Set(Array.from({ length: 100 }, newIdempotencyKey));

    expect(keys.size).toBe(100);
    for (const key of keys) {
      expect(key).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });
});
