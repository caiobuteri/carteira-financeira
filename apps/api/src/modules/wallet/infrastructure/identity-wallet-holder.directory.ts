import { Injectable } from '@nestjs/common';
import { UserDirectory } from '../../identity/application/user-directory.js';
import { WalletHolderDirectory, type WalletHolder } from '../application/ports.js';

/**
 * Adaptador da porta WalletHolderDirectory sobre a API pública do módulo de
 * identidade. Se identidade virar um serviço separado, só esta classe muda
 * (passa a ser um cliente HTTP); o domínio e os casos de uso da carteira não.
 */
@Injectable()
export class IdentityWalletHolderDirectory extends WalletHolderDirectory {
  constructor(private readonly users: UserDirectory) {
    super();
  }

  async findByEmailOrCpf(key: string): Promise<WalletHolder | null> {
    const user = await this.users.findByEmailOrCpf(key);
    return user && { userId: user.id, name: user.name };
  }

  async findById(userId: string): Promise<WalletHolder | null> {
    const user = await this.users.findById(userId);
    return user && { userId: user.id, name: user.name };
  }

  findNames(userIds: readonly string[]): Promise<ReadonlyMap<string, string>> {
    return this.users.findNames(userIds);
  }
}
