import type { Cpf } from './cpf.js';
import type { Email } from './email.js';
import { InvalidNameError } from './identity.errors.js';

export interface UserProps {
  readonly id: string;
  readonly name: string;
  readonly email: Email;
  readonly cpf: Cpf;
  readonly passwordHash: string;
  readonly createdAt: Date;
}

/** Remove espaços extras e valida o tamanho (2 a 120 caracteres). */
export function normalizeUserName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 120) throw new InvalidNameError();
  return name;
}

/** Titular de uma carteira. Existe um único tipo de usuário: qualquer um envia e recebe. */
export class User {
  readonly id: string;
  readonly name: string;
  readonly email: Email;
  readonly cpf: Cpf;
  readonly passwordHash: string;
  readonly createdAt: Date;

  private constructor(props: UserProps) {
    this.id = props.id;
    this.name = props.name;
    this.email = props.email;
    this.cpf = props.cpf;
    this.passwordHash = props.passwordHash;
    this.createdAt = props.createdAt;
  }

  static register(props: UserProps): User {
    return new User({ ...props, name: normalizeUserName(props.name) });
  }

  /** Reconstitui a partir da persistência (os dados já foram validados no cadastro). */
  static restore(props: UserProps): User {
    return new User(props);
  }
}
