export type RefreshTokenState = 'active' | 'expired' | 'revoked' | 'rotated';

export interface RefreshTokenProps {
  readonly id: string;
  readonly userId: string;
  /** Todos os tokens gerados a partir de um mesmo login formam uma família. */
  readonly familyId: string;
  readonly expiresAt: Date;
  readonly revokedAt: Date | null;
  readonly replacedById: string | null;
}

/**
 * Refresh token com rotação: cada uso gera um novo token e invalida o anterior.
 * Um token já trocado sendo apresentado de novo indica roubo (o legítimo e o
 * atacante têm a mesma cópia), e a resposta é revogar a família inteira.
 */
export class RefreshToken {
  private constructor(private readonly props: RefreshTokenProps) {}

  static issue(params: {
    id: string;
    userId: string;
    familyId: string;
    now: Date;
    ttlDays: number;
  }): RefreshToken {
    const expiresAt = new Date(params.now.getTime() + params.ttlDays * 24 * 60 * 60 * 1000);
    return new RefreshToken({
      id: params.id,
      userId: params.userId,
      familyId: params.familyId,
      expiresAt,
      revokedAt: null,
      replacedById: null,
    });
  }

  static restore(props: RefreshTokenProps): RefreshToken {
    return new RefreshToken(props);
  }

  get id(): string {
    return this.props.id;
  }

  get userId(): string {
    return this.props.userId;
  }

  get familyId(): string {
    return this.props.familyId;
  }

  get expiresAt(): Date {
    return this.props.expiresAt;
  }

  stateAt(now: Date): RefreshTokenState {
    if (this.props.replacedById !== null) return 'rotated';
    if (this.props.revokedAt !== null) return 'revoked';
    if (this.props.expiresAt.getTime() <= now.getTime()) return 'expired';
    return 'active';
  }
}
