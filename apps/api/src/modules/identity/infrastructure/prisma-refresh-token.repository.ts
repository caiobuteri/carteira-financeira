import { Injectable } from '@nestjs/common';
import { PrismaUnitOfWork } from '../../../shared/infrastructure/database/prisma-unit-of-work.js';
import { RefreshTokenRepository } from '../application/ports.js';
import { RefreshToken } from '../domain/refresh-token.js';

interface RefreshTokenRow {
  id: string;
  user_id: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by_id: string | null;
}

@Injectable()
export class PrismaRefreshTokenRepository extends RefreshTokenRepository {
  constructor(private readonly uow: PrismaUnitOfWork) {
    super();
  }

  async add(token: RefreshToken, tokenHash: string, createdAt: Date): Promise<void> {
    await this.uow.client.refreshToken.create({
      data: {
        id: token.id,
        userId: token.userId,
        familyId: token.familyId,
        tokenHash,
        expiresAt: token.expiresAt,
        createdAt,
      },
    });
  }

  async findByHashForUpdate(tokenHash: string): Promise<RefreshToken | null> {
    // O Prisma não expressa FOR UPDATE; a query é parametrizada (sem risco de SQL injection).
    const [row] = await this.uow.transactionClient.$queryRaw<RefreshTokenRow[]>`
      SELECT id, user_id, family_id, expires_at, revoked_at, replaced_by_id
      FROM refresh_tokens
      WHERE token_hash = ${tokenHash}
      FOR UPDATE`;
    if (!row) return null;

    return RefreshToken.restore({
      id: row.id,
      userId: row.user_id,
      familyId: row.family_id,
      expiresAt: row.expires_at,
      revokedAt: row.revoked_at,
      replacedById: row.replaced_by_id,
    });
  }

  async markRotated(id: string, replacedById: string, at: Date): Promise<void> {
    await this.uow.client.refreshToken.update({
      where: { id },
      data: { revokedAt: at, replacedById },
    });
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    await this.uow.client.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: at },
    });
  }
}
