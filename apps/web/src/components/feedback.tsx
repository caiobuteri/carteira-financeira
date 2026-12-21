import type { ReactNode } from 'react';
import type { ApiError } from '../api/http';

export function Spinner({ label = 'Carregando…' }: { label?: string }) {
  return (
    <output className="spinner-wrap">
      <span className="spinner" aria-hidden="true" />
      <span className="visually-hidden">{label}</span>
    </output>
  );
}

export function SplashScreen() {
  return (
    <div className="splash">
      <Spinner label="Recuperando sua sessão…" />
    </div>
  );
}

export function ErrorAlert({ error, onRetry }: { error: ApiError; onRetry?: () => void }) {
  return (
    <div className="alert alert-error" role="alert">
      <p>{error.message}</p>
      {error.requestId && <p className="alert-meta">Código para o suporte: {error.requestId}</p>}
      {onRetry && (
        <button type="button" className="button button-small button-ghost" onClick={onRetry}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

export function SuccessAlert({ children }: { children: ReactNode }) {
  return <output className="alert alert-success">{children}</output>;
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
