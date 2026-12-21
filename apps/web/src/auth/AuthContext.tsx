import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authApi } from '../api/endpoints';
import { http } from '../api/http';
import type { UserProfile } from '../api/types';

export type AuthState =
  /** Recarregou a página: tentando recuperar a sessão pelo cookie. */
  | { readonly status: 'restoring' }
  | { readonly status: 'anonymous' }
  | { readonly status: 'authenticated'; readonly user: UserProfile };

interface AuthContextValue {
  readonly state: AuthState;
  readonly login: (email: string, password: string) => Promise<void>;
  readonly logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Logout numa aba encerra as outras: elas ainda guardam em memória um access token
 * válido por até 15 minutos.
 */
const sessionChannel =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('carteira:session');

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'restoring' });

  const endLocalSession = useCallback(() => {
    http.setAccessToken(null);
    setState({ status: 'anonymous' });
  }, []);

  useEffect(() => {
    let active = true;
    const settle = (next: AuthState) => {
      if (active) setState(next);
    };

    void authApi
      .restoreSession()
      .then(async (restored) => (restored ? authApi.me() : null))
      .then(
        (user) => settle(user ? { status: 'authenticated', user } : { status: 'anonymous' }),
        () => settle({ status: 'anonymous' }),
      );
    return () => {
      active = false;
    };
  }, []);

  // O HttpClient avisa quando uma renovação é recusada: a sessão acabou de vez.
  useEffect(() => http.onSessionExpired(endLocalSession), [endLocalSession]);

  useEffect(() => {
    if (!sessionChannel) return;
    const onMessage = (event: MessageEvent<unknown>) => {
      if (event.data === 'logout') endLocalSession();
    };
    sessionChannel.addEventListener('message', onMessage);
    return () => sessionChannel.removeEventListener('message', onMessage);
  }, [endLocalSession]);

  const login = useCallback(async (email: string, password: string) => {
    const token = await authApi.login(email, password);
    http.setAccessToken(token.accessToken);
    const user = await authApi.me();
    setState({ status: 'authenticated', user });
  }, []);

  /**
   * Se o servidor não confirmar o logout, o erro sobe e a sessão continua: fingir que
   * saiu deixaria no navegador um cookie de refresh ainda válido.
   */
  const logout = useCallback(async () => {
    await authApi.logout();
    sessionChannel?.postMessage('logout');
    endLocalSession();
  }, [endLocalSession]);

  const value = useMemo(() => ({ state, login, logout }), [state, login, logout]);
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthContextValue {
  const value = use(AuthContext);
  if (!value) throw new Error('useAuth precisa estar dentro de <AuthProvider>.');
  return value;
}

/** Usuário logado. Só para telas atrás de <RequireAuth>. */
export function useCurrentUser(): UserProfile {
  const { state } = useAuth();
  if (state.status !== 'authenticated') throw new Error('useCurrentUser exige uma sessão autenticada.');
  return state.user;
}
