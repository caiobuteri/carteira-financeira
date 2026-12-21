import { useState } from 'react';

/** UUID v4. crypto.randomUUID só existe em contexto seguro; getRandomValues existe sempre. */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();

  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Uma Idempotency-Key por intenção do usuário.
 *
 * Enquanto ele reenvia os mesmos dados (duplo clique, nova tentativa depois de um
 * timeout), a chave é a mesma: se a primeira tentativa chegou ao servidor, a segunda
 * recebe a mesma resposta em vez de mover o dinheiro de novo. Se ele muda os dados,
 * a chave muda (o servidor recusaria a mesma chave com outro corpo). Depois do
 * sucesso, `reset` libera uma chave nova para a próxima operação.
 */
export class IntentKey {
  private current: { readonly fingerprint: string; readonly key: string } | null = null;

  constructor(private readonly generate: () => string = newIdempotencyKey) {}

  keyFor(payload: unknown): string {
    const fingerprint = JSON.stringify(payload);
    if (this.current?.fingerprint !== fingerprint) {
      this.current = { fingerprint, key: this.generate() };
    }
    return this.current.key;
  }

  reset(): void {
    this.current = null;
  }
}

/** A mesma IntentKey durante toda a vida do componente. */
export function useIntentKey(): IntentKey {
  const [intent] = useState(() => new IntentKey());
  return intent;
}
