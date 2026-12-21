export interface FieldViolation {
  readonly field: string;
  readonly message: string;
}

/** Erro da API, já traduzido do Problem Details (RFC 9457) que o backend devolve. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** Identificador estável (ex.: insufficient-funds): é nele que a interface decide o que fazer. */
    readonly code: string,
    message: string,
    readonly violations: readonly FieldViolation[] = [],
    /** Correlaciona com o log do backend: o usuário pode informá-lo ao suporte. */
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** Mensagem de validação de um campo, para mostrar ao lado do input. */
  fieldMessage(field: string): string | undefined {
    return this.violations.find((violation) => violation.field === field)?.message;
  }
}

export function asApiError(reason: unknown): ApiError {
  return reason instanceof ApiError
    ? reason
    : new ApiError(0, 'unexpected-error', 'Algo deu errado. Tente novamente em instantes.');
}

const networkError = () =>
  new ApiError(0, 'network-error', 'Sem conexão com o servidor. Verifique sua internet e tente de novo.');

interface ProblemBody {
  readonly code?: string;
  readonly title?: string;
  readonly detail?: string;
  readonly errors?: FieldViolation[];
  readonly requestId?: string;
}

async function errorFrom(response: Response): Promise<ApiError> {
  const problem = (await response.json().catch(() => ({}))) as ProblemBody;
  return new ApiError(
    response.status,
    problem.code ?? `http-${response.status}`,
    problem.detail ?? problem.title ?? 'Não foi possível concluir a operação.',
    problem.errors ?? [],
    problem.requestId,
  );
}

export interface RequestOptions {
  readonly method?: 'GET' | 'POST';
  readonly body?: unknown;
  /** Obrigatória nas rotas que movem dinheiro: o backend recusa sem ela. */
  readonly idempotencyKey?: string;
  /** false nas rotas públicas: ali um 401 é resposta (senha errada), não sessão vencida. */
  readonly authenticated?: boolean;
  readonly signal?: AbortSignal;
}

type LockRunner = (task: () => Promise<boolean>) => Promise<boolean>;

export interface HttpClientOptions {
  readonly baseUrl?: string;
  readonly fetch?: typeof fetch;
  /** Exclusão mútua das renovações entre abas do navegador. */
  readonly withRefreshLock?: LockRunner;
}

/**
 * Web Locks API: com duas abas abertas, a segunda renova só depois da primeira, já
 * com o cookie novo. Fora de contexto seguro (sem navigator.locks), vale só a
 * deduplicação dentro da aba.
 */
const browserRefreshLock: LockRunner = (task) =>
  typeof navigator === 'undefined' || !('locks' in navigator)
    ? task()
    : navigator.locks.request('carteira:refresh-session', task);

/**
 * Cliente HTTP da aplicação.
 *
 * - O access token (JWT de 15 min) fica só em memória: um XSS não o encontra em
 *   localStorage, e ele some ao fechar a aba.
 * - O refresh token fica num cookie httpOnly que o JavaScript nunca lê; o navegador
 *   o envia sozinho, e só para /api/v1/auth.
 * - Um 401 numa rota autenticada dispara uma renovação e a repetição da requisição.
 */
export class HttpClient {
  private accessToken: string | null = null;
  private refreshInFlight: Promise<boolean> | null = null;
  private sessionExpiredListener: (() => void) | null = null;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly withRefreshLock: LockRunner;

  constructor(options: HttpClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? '/api/v1';
    this.fetchFn = options.fetch ?? ((input, init) => fetch(input, init));
    this.withRefreshLock = options.withRefreshLock ?? browserRefreshLock;
  }

  setAccessToken(token: string | null): void {
    this.accessToken = token;
  }

  /** Avisado quando a sessão acabou de vez (a renovação foi recusada). Devolve o cancelamento. */
  onSessionExpired(listener: () => void): () => void {
    this.sessionExpiredListener = listener;
    return () => {
      if (this.sessionExpiredListener === listener) this.sessionExpiredListener = null;
    };
  }

  async request<T>(path: string, options: RequestOptions = {}): Promise<T> {
    const authenticated = options.authenticated ?? true;
    let response = await this.send(path, options, authenticated);

    if (response.status === 401 && authenticated) {
      // Access token vencido: renova e repete uma única vez, com a mesma Idempotency-Key
      // (o 401 vem do guard, antes de a operação executar).
      if (await this.refreshSession()) {
        response = await this.send(path, options, authenticated);
      } else {
        this.sessionExpiredListener?.();
      }
    }

    if (!response.ok) throw await errorFrom(response);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  /**
   * Renova a sessão pelo cookie. Uma renovação por vez: o backend rotaciona o refresh
   * token a cada uso e trata a reapresentação de um token já trocado como roubo,
   * revogando a sessão inteira. Duas renovações simultâneas com o mesmo cookie
   * derrubariam o próprio usuário. Por isso as chamadas concorrentes dividem a mesma
   * promessa, e abas diferentes passam por um lock.
   */
  refreshSession(): Promise<boolean> {
    this.refreshInFlight ??= this.withRefreshLock(() => this.renew()).finally(() => {
      this.refreshInFlight = null;
    });
    return this.refreshInFlight;
  }

  private async renew(): Promise<boolean> {
    let response: Response;
    try {
      response = await this.fetchFn(`${this.baseUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'same-origin',
      });
    } catch {
      // Sem rede, a sessão não necessariamente acabou: o erro sobe e o usuário continua logado.
      throw networkError();
    }

    // Só o 401 encerra a sessão (cookie ausente, vencido ou revogado). Um 429 ou um 5xx
    // é falha passageira: o erro sobe e o usuário continua logado.
    if (response.status === 401) {
      this.accessToken = null;
      return false;
    }
    if (!response.ok) throw await errorFrom(response);

    this.accessToken = ((await response.json()) as { accessToken: string }).accessToken;
    return true;
  }

  private async send(path: string, options: RequestOptions, authenticated: boolean): Promise<Response> {
    const headers = new Headers({ Accept: 'application/json' });
    if (options.body !== undefined) headers.set('Content-Type', 'application/json');
    if (authenticated && this.accessToken) headers.set('Authorization', `Bearer ${this.accessToken}`);
    if (options.idempotencyKey) headers.set('Idempotency-Key', options.idempotencyKey);

    try {
      return await this.fetchFn(`${this.baseUrl}${path}`, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        credentials: 'same-origin',
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw networkError();
    }
  }
}

export const http = new HttpClient();
