import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../../config/app-config.js';
import { Cpf } from '../domain/cpf.js';

const VERSION = 'v1';
const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

/**
 * Protege o CPF em repouso com duas técnicas complementares:
 *
 * - Criptografia AES-256-GCM (autenticada): o CPF é recuperável só com a chave.
 *   O id do usuário entra como AAD, então um cifrado copiado para outra linha
 *   não decifra. O prefixo de versão ("v1") permite rotacionar a chave.
 * - Blind index HMAC-SHA256 (com chave separada): permite buscar o destinatário
 *   por CPF e garantir unicidade sem decifrar nada. Sem a chave, o espaço de
 *   ~10^9 CPFs não pode ser testado por força bruta, como seria com SHA-256 puro.
 */
@Injectable()
export class CpfProtector {
  private readonly encryptionKey: Buffer;
  private readonly hmacKey: Buffer;

  constructor(config: AppConfig) {
    this.encryptionKey = config.crypto.cpfEncryptionKey;
    this.hmacKey = config.crypto.cpfHmacKey;
  }

  encrypt(cpf: Cpf, userId: string): string {
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.encryptionKey, iv);
    cipher.setAAD(additionalData(userId));
    const ciphertext = Buffer.concat([cipher.update(cpf.digits, 'utf8'), cipher.final()]);

    return [VERSION, iv, cipher.getAuthTag(), ciphertext]
      .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
      .join('.');
  }

  decrypt(payload: string, userId: string): Cpf {
    const [version, iv, tag, ciphertext] = payload.split('.');
    if (version !== VERSION || !iv || !tag || !ciphertext) {
      throw new Error('Formato de CPF cifrado desconhecido');
    }

    const decipher = createDecipheriv(ALGORITHM, this.encryptionKey, Buffer.from(iv, 'base64url'));
    decipher.setAAD(additionalData(userId));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    // final() lança erro se o cifrado, a tag ou o AAD tiverem sido adulterados.
    const digits = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64url')),
      decipher.final(),
    ]).toString('utf8');

    return Cpf.parse(digits);
  }

  blindIndex(cpf: Cpf): string {
    return createHmac('sha256', this.hmacKey).update(cpf.digits).digest('hex');
  }
}

function additionalData(userId: string): Buffer {
  return Buffer.from(`user:${userId}`, 'utf8');
}
