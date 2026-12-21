import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { SplashScreen } from '../components/feedback';
import { useAuth } from './AuthContext';

/** Telas da conta: sem sessão, vai para o login e volta para cá depois. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'restoring') return <SplashScreen />;
  if (state.status === 'anonymous') {
    return <Navigate to="/entrar" replace state={{ from: location.pathname + location.search }} />;
  }
  return children;
}

/** Login e cadastro: quem já está logado segue para onde ia. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'restoring') return <SplashScreen />;
  if (state.status === 'authenticated') return <Navigate to={returnPath(location.state)} replace />;
  return children;
}

/** Só caminhos internos: um destino externo viraria open redirect. */
function returnPath(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  return typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') ? from : '/';
}
