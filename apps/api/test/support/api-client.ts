import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request, { type Response } from 'supertest';
import { signUpData, type SignUpData } from './factories.js';

export interface Session {
  readonly id: string;
  readonly walletId: string;
  readonly credentials: SignUpData;
  readonly accessToken: string;
  readonly refreshCookie: string;
}

/** Cliente HTTP dos testes E2E: atalhos para os passos que quase todo teste repete. */
export class ApiClient {
  private constructor(private readonly baseUrl: string) {}

  /**
   * Sobe a aplicação numa porta efêmera. Com a URL fixa, o supertest não abre e fecha
   * o servidor a cada requisição, o que quebraria os testes com requisições simultâneas.
   */
  static async listen(app: NestExpressApplication): Promise<ApiClient> {
    await app.listen(0, '127.0.0.1');
    return new ApiClient(await app.getUrl());
  }

  get http() {
    return request(this.baseUrl);
  }

  async signUp(data: SignUpData = signUpData()): Promise<{ id: string; walletId: string }> {
    const response = await this.http.post('/api/v1/users').send(data).expect(201);
    const body = response.body as { user: { id: string }; wallet: { id: string } };
    return { id: body.user.id, walletId: body.wallet.id };
  }

  async login(email: string, password: string): Promise<{ accessToken: string; refreshCookie: string }> {
    const response = await this.http.post('/api/v1/auth/login').send({ email, password }).expect(200);
    const body = response.body as { accessToken: string };
    return { accessToken: body.accessToken, refreshCookie: refreshCookieOf(response) };
  }

  /** Cadastro + login: um usuário pronto para operar. */
  async newSession(name?: string): Promise<Session> {
    const credentials = signUpData(name);
    const { id, walletId } = await this.signUp(credentials);
    return { id, walletId, credentials, ...(await this.login(credentials.email, credentials.password)) };
  }

  get(session: Session, path: string) {
    return this.http.get(path).auth(session.accessToken, { type: 'bearer' });
  }

  /** POST autenticado com Idempotency-Key, obrigatória nas rotas que movem dinheiro. */
  post(session: Session, path: string, body: object = {}, idempotencyKey: string = randomUUID()) {
    return this.http
      .post(path)
      .auth(session.accessToken, { type: 'bearer' })
      .set('Idempotency-Key', idempotencyKey)
      .send(body);
  }

  async balanceOf(session: Session): Promise<number> {
    const response = await this.get(session, '/api/v1/wallet').expect(200);
    return (response.body as { balanceCents: number }).balanceCents;
  }
}

export function setCookies(response: Response): string[] {
  const raw = response.headers['set-cookie'] as string | string[] | undefined;
  if (raw === undefined) return [];
  return Array.isArray(raw) ? raw : [raw];
}

/** `refresh_token=<valor>`, pronto para reenviar no header Cookie. */
export function refreshCookieOf(response: Response): string {
  const cookie = setCookies(response).find((value) => value.startsWith('refresh_token='));
  if (!cookie) throw new Error('A resposta não trouxe o cookie refresh_token');
  return cookie.split(';')[0] as string;
}

/** Formata 52998224725 como 529.982.247-25. */
export function formatCpf(cpf: string): string {
  return cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
}
