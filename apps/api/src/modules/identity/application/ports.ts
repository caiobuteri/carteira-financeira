import type { Cpf } from '../domain/cpf.js';
import type { Email } from '../domain/email.js';
import type { RefreshToken } from '../domain/refresh-token.js';
import type { User } from '../domain/user.js';

/*
 * Portas do módulo de identidade. São classes abstratas (e não interfaces) porque
 * interfaces somem na compilação e o Nest precisa de um token em runtime para a
 * injeção de dependência. Os adaptadores ficam em ../infrastructure.
 */

export abstract class UserRepository {
  /** Lança UserAlreadyExistsError quando e-mail ou CPF já estão cadastrados. */
  abstract add(user: User): Promise<void>;
  abstract findById(id: string): Promise<User | null>;
  abstract findByEmail(email: Email): Promise<User | null>;
  abstract findByCpf(cpf: Cpf): Promise<User | null>;
  /** Projeção leve (sem decifrar CPF), para exibir nomes de contrapartes. */
  abstract findNames(ids: readonly string[]): Promise<ReadonlyMap<string, string>>;
}

export abstract class PasswordHasher {
  abstract hash(plain: string): Promise<string>;
  /**
   * Sem hash (usuário inexistente), compara contra um hash fictício e retorna false:
   * o tempo de resposta não revela se o e-mail está cadastrado.
   */
  abstract verify(plain: string, hash: string | undefined): Promise<boolean>;
}

export abstract class RefreshTokenRepository {
  abstract add(token: RefreshToken, tokenHash: string, createdAt: Date): Promise<void>;
  /** Busca pelo hash travando a linha (FOR UPDATE): renovações simultâneas do mesmo token são serializadas. */
  abstract findByHashForUpdate(tokenHash: string): Promise<RefreshToken | null>;
  abstract markRotated(id: string, replacedById: string, at: Date): Promise<void>;
  /** Revoga todos os tokens ainda válidos da família (reuso detectado ou logout). */
  abstract revokeFamily(familyId: string, at: Date): Promise<void>;
}

export interface IssuedAccessToken {
  readonly token: string;
  readonly expiresInSeconds: number;
}

export abstract class AccessTokenService {
  abstract issue(userId: string): Promise<IssuedAccessToken>;
  /** Retorna o id do usuário; lança InvalidAccessTokenError se o token for inválido ou expirado. */
  abstract verify(token: string): Promise<{ userId: string }>;
}
