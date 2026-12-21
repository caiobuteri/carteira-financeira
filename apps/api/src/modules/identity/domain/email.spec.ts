import { Email } from './email.js';
import { InvalidEmailError } from './identity.errors.js';

describe('Email', () => {
  it('normaliza espaços e caixa: duas grafias não viram duas contas', () => {
    expect(Email.create('  Maria.Silva@Example.COM ').value).toBe('maria.silva@example.com');
    expect(Email.create('a@b.co').equals(Email.create('A@B.CO'))).toBe(true);
  });

  it.each(['sem-arroba', 'a@b', 'a b@c.com', `${'a'.repeat(250)}@b.com`])('rejeita %s', (raw) => {
    expect(() => Email.create(raw)).toThrow(InvalidEmailError);
  });
});
