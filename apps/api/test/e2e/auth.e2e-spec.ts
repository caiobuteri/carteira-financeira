import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiClient, formatCpf, refreshCookieOf, setCookies } from '../support/api-client.js';
import { signUpData } from '../support/factories.js';
import { createTestApp } from '../support/test-app.js';
import { TEST_ENV } from '../support/test-config.js';

const base64url = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');

function decodePayload(token: string): Record<string, unknown> {
  return JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString()) as Record<
    string,
    unknown
  >;
}

describe('Cadastro e autenticação (E2E)', () => {
  let app: NestExpressApplication;
  let api: ApiClient;

  beforeAll(async () => {
    app = await createTestApp();
    api = await ApiClient.listen(app);
  });

  afterAll(async () => {
    await app?.close();
  });

  describe('POST /api/v1/users (cadastro)', () => {
    it('cria o usuário e a carteira com o bônus; o CPF volta mascarado e a senha não aparece', async () => {
      const data = signUpData('Maria Silva');

      const response = await api.http.post('/api/v1/users').send(data).expect(201);

      expect(response.body).toEqual({
        user: {
          id: expect.any(String),
          name: 'Maria Silva',
          email: data.email,
          cpf: `***.${data.cpf.slice(3, 6)}.${data.cpf.slice(6, 9)}-**`,
          createdAt: expect.any(String),
        },
        wallet: { id: expect.any(String), balanceCents: 10_000 },
      });
      expect(response.text).not.toContain(data.password);
    });

    it('e-mail ou CPF já cadastrados: 409 com a mesma mensagem nos dois casos', async () => {
      const data = signUpData();
      await api.signUp(data);

      // Mesmo e-mail com outra caixa e mesmo CPF com pontuação: são a mesma pessoa.
      const sameEmail = await api.http
        .post('/api/v1/users')
        .send({ ...signUpData(), email: data.email.toUpperCase() })
        .expect(409);
      const sameCpf = await api.http
        .post('/api/v1/users')
        .send({ ...signUpData(), cpf: formatCpf(data.cpf) })
        .expect(409);

      expect(sameEmail.body).toMatchObject({ status: 409, code: 'user-already-exists' });
      expect(sameCpf.body).toMatchObject({ status: 409, code: 'user-already-exists' });
      expect(sameEmail.body.detail).toBe(sameCpf.body.detail);
    });

    it('dados inválidos: 400 em Problem Details, apontando cada campo (inclusive campos extras)', async () => {
      const response = await api.http
        .post('/api/v1/users')
        .send({ name: 'A', email: 'não-é-email', cpf: '111.111.111-11', password: '123', role: 'admin' })
        .expect(400);

      expect(response.headers['content-type']).toMatch(/^application\/problem\+json/);
      expect(response.body).toMatchObject({
        type: 'urn:problem:carteira:validation-error',
        title: 'Requisição inválida',
        status: 400,
        code: 'validation-error',
        instance: '/api/v1/users',
      });
      const fields = (response.body.errors as { field: string }[]).map((error) => error.field);
      expect(fields).toEqual(expect.arrayContaining(['name', 'email', 'cpf', 'password', '(corpo)']));
    });
  });

  describe('login e sessão', () => {
    it('login devolve o access token no corpo e o refresh token só num cookie httpOnly', async () => {
      const data = signUpData();
      await api.signUp(data);

      const response = await api.http
        .post('/api/v1/auth/login')
        .send({ email: data.email, password: data.password })
        .expect(200);

      expect(response.body).toEqual({ accessToken: expect.any(String), tokenType: 'Bearer', expiresIn: 900 });
      const cookie = setCookies(response).find((value) => value.startsWith('refresh_token=')) ?? '';
      expect(cookie).toMatch(/; HttpOnly/i);
      expect(cookie).toMatch(/; SameSite=Strict/i);
      expect(cookie).toMatch(/; Path=\/api\/v1\/auth/);
      const refreshToken = refreshCookieOf(response).split('=')[1] ?? '';
      expect(refreshToken).toHaveLength(43);
      expect(response.text).not.toContain(refreshToken);
    });

    it('senha errada e e-mail inexistente recebem a mesma resposta (sem enumeração de contas)', async () => {
      const data = signUpData();
      await api.signUp(data);

      const wrongPassword = await api.http
        .post('/api/v1/auth/login')
        .send({ email: data.email, password: 'senha-errada-123' })
        .expect(401);
      const unknownEmail = await api.http
        .post('/api/v1/auth/login')
        .send({ email: 'ninguem.aqui@example.com', password: data.password })
        .expect(401);

      expect(wrongPassword.body.code).toBe('invalid-credentials');
      expect(unknownEmail.body.code).toBe('invalid-credentials');
      expect(wrongPassword.body.detail).toBe(unknownEmail.body.detail);
    });

    it('GET /users/me: sem token 401; com token, o perfil com o CPF mascarado', async () => {
      const session = await api.newSession('Maria');

      const anonymous = await api.http.get('/api/v1/users/me').expect(401);
      expect(anonymous.body.code).toBe('authentication-required');

      const profile = await api.get(session, '/api/v1/users/me').expect(200);
      expect(profile.body).toEqual({
        id: session.id,
        name: 'Maria',
        email: session.credentials.email,
        cpf: expect.stringMatching(/^\*\*\*\.\d{3}\.\d{3}-\*\*$/),
        createdAt: expect.any(String),
      });
    });

    it('access token forjado, sem assinatura, expirado ou de outra audiência é recusado', async () => {
      const session = await api.newSession();
      const claims = decodePayload(session.accessToken);
      const signer = new JwtService();
      const resign = (changes: object, secret = TEST_ENV.JWT_ACCESS_SECRET as string) =>
        signer.sign({ ...claims, ...changes }, { secret });
      const now = Math.floor(Date.now() / 1000);

      // Controle: o mesmo conteúdo, reassinado com a chave certa, é aceito. Então cada
      // recusa abaixo se deve só à alteração testada.
      await api.http.get('/api/v1/users/me').auth(resign({}), { type: 'bearer' }).expect(200);

      const forged = {
        'assinado com outra chave': resign({}, 'outra-chave-secreta-com-mais-de-32-caracteres'),
        'alg none (sem assinatura)': `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url(claims)}.`,
        expirado: resign({ iat: now - 1_000, exp: now - 60 }),
        'de outra audiência': resign({ aud: 'outro-servico' }),
        'de outro emissor': resign({ iss: 'outro-emissor' }),
        'que não é um JWT': 'isto-nao-e-um-jwt',
      };
      for (const [reason, token] of Object.entries(forged)) {
        const response = await api.http.get('/api/v1/users/me').auth(token, { type: 'bearer' });
        expect(response.status, reason).toBe(401);
        expect(response.body.code, reason).toBe('invalid-access-token');
      }
    });

    it('refresh rotaciona o token; reapresentar um token já trocado revoga a família inteira', async () => {
      const session = await api.newSession();

      const rotation = await api.http
        .post('/api/v1/auth/refresh')
        .set('Cookie', session.refreshCookie)
        .expect(200);
      expect(rotation.body).toMatchObject({ accessToken: expect.any(String), tokenType: 'Bearer' });
      const rotated = refreshCookieOf(rotation);
      expect(rotated).not.toBe(session.refreshCookie);

      // O token antigo já foi trocado: reaparecer indica roubo.
      const reuse = await api.http
        .post('/api/v1/auth/refresh')
        .set('Cookie', session.refreshCookie)
        .expect(401);
      expect(reuse.body.code).toBe('refresh-token-reused');

      // A família inteira caiu, inclusive o token novo (que pode estar com o atacante).
      const afterRevocation = await api.http.post('/api/v1/auth/refresh').set('Cookie', rotated).expect(401);
      expect(afterRevocation.body.code).toBe('invalid-refresh-token');
    });

    it('refresh sem cookie: 401', async () => {
      const response = await api.http.post('/api/v1/auth/refresh').expect(401);
      expect(response.body.code).toBe('invalid-refresh-token');
    });

    it('logout revoga a sessão e apaga o cookie', async () => {
      const session = await api.newSession();

      const response = await api.http
        .post('/api/v1/auth/logout')
        .set('Cookie', session.refreshCookie)
        .expect(204);

      const cleared = setCookies(response).find((value) => value.startsWith('refresh_token=')) ?? '';
      expect(cleared).toMatch(/^refresh_token=;/);
      expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/);
      await api.http.post('/api/v1/auth/refresh').set('Cookie', session.refreshCookie).expect(401);
    });
  });
});
