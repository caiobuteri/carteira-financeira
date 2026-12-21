import { Prisma } from '../../../generated/prisma/client.js';
import { isRetryableTransactionError, isUniqueViolation } from './prisma-errors.js';

function knownError(code: string, meta?: Record<string, unknown>) {
  return new Prisma.PrismaClientKnownRequestError('erro', { code, clientVersion: 'test', meta });
}

describe('isUniqueViolation', () => {
  // Formato real observado com Prisma 7 + @prisma/adapter-pg.
  const adapterError = knownError('P2002', {
    driverAdapterError: {
      name: 'DriverAdapterError',
      cause: {
        originalCode: '23505',
        kind: 'UniqueConstraintViolation',
        constraint: { index: 'users_email_key' },
        table: 'users',
      },
    },
    modelName: 'User',
  });

  it('reconhece P2002 e filtra pela constraint violada', () => {
    expect(isUniqueViolation(adapterError)).toBe(true);
    expect(isUniqueViolation(adapterError, 'users_email_key')).toBe(true);
    expect(isUniqueViolation(adapterError, 'users_cpf_hash_key')).toBe(false);
  });

  it('aceita o formato clássico (meta.target)', () => {
    expect(
      isUniqueViolation(knownError('P2002', { target: ['users_cpf_hash_key'] }), 'users_cpf_hash_key'),
    ).toBe(true);
  });

  it('ignora outros erros', () => {
    expect(isUniqueViolation(knownError('P2025'))).toBe(false);
    expect(isUniqueViolation(new Error('qualquer'))).toBe(false);
  });
});

describe('isRetryableTransactionError', () => {
  it('trata P2034 (conflito de escrita/deadlock) como repetível', () => {
    expect(isRetryableTransactionError(knownError('P2034'))).toBe(true);
  });

  it('reconhece o deadlock como o adapter-pg o reporta (P2010 + SQLSTATE 40P01)', () => {
    const deadlock = knownError('P2010', {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: {
          originalCode: '40P01',
          originalMessage: 'deadlock detected',
          kind: 'TransactionWriteConflict',
        },
      },
    });

    expect(isRetryableTransactionError(deadlock)).toBe(true);
  });

  it('não repete erros de negócio ou de constraint', () => {
    expect(isRetryableTransactionError(knownError('P2002'))).toBe(false);
    expect(isRetryableTransactionError(new Error('x'))).toBe(false);
  });
});
