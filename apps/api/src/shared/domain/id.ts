import { v7 as uuidv7 } from 'uuid';

/**
 * Identificadores UUIDv7: ordenados pelo instante de criação, então novas linhas
 * entram no fim do índice B-tree (menos fragmentação que o UUIDv4 aleatório) e,
 * ao contrário de um id sequencial, não permitem enumerar recursos.
 */
export function newId(): string {
  return uuidv7();
}
