import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';

/**
 * Carrega arquivos .env sem sobrescrever variáveis já definidas no ambiente.
 * Em containers não há arquivo: a configuração vem só de variáveis de ambiente.
 */
export function loadEnvFiles(files: readonly string[], target: NodeJS.ProcessEnv = process.env): void {
  for (const file of files) {
    const path = resolve(file);
    if (!existsSync(path)) continue;

    const values = parseEnv(readFileSync(path, 'utf8'));
    for (const [key, value] of Object.entries(values)) {
      if (target[key] === undefined && value !== undefined) target[key] = value;
    }
  }
}
