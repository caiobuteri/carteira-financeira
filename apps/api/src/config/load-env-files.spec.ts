import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnvFiles } from './load-env-files.js';

describe('loadEnvFiles', () => {
  const dir = mkdtempSync(join(tmpdir(), 'env-'));
  const first = join(dir, 'first.env');
  const second = join(dir, 'second.env');
  writeFileSync(first, 'A=from-first\nB=from-first\n');
  writeFileSync(second, 'B=from-second\nC=from-second\n');

  it('não sobrescreve variáveis já definidas no ambiente', () => {
    const target: NodeJS.ProcessEnv = { A: 'from-env' };

    loadEnvFiles([first], target);

    expect(target.A).toBe('from-env');
    expect(target.B).toBe('from-first');
  });

  it('dá precedência ao primeiro arquivo da lista e ignora arquivos inexistentes', () => {
    const target: NodeJS.ProcessEnv = {};

    loadEnvFiles([join(dir, 'missing.env'), first, second], target);

    expect(target).toEqual({ A: 'from-first', B: 'from-first', C: 'from-second' });
  });
});
