/**
 * Carteiras de sistema, criadas pela migration inicial (ids fixos).
 *
 * CASH_IN é a contrapartida de todo dinheiro que entra na plataforma (depósitos
 * e bônus): recebe os lançamentos negativos. Assim o ledger fecha em zero e o
 * total emitido é simplesmente -SUM(lançamentos da CASH_IN). Ela não tem saldo
 * materializado, para não virar uma linha disputada por todos os depósitos.
 */
export const SYSTEM_WALLET_IDS = {
  CASH_IN: '00000000-0000-7000-8000-000000000001',
} as const;
