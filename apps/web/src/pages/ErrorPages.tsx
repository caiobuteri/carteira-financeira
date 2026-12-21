import { isRouteErrorResponse, Link, useRouteError } from 'react-router';

export function NotFoundPage() {
  return (
    <main className="auth">
      <title>Página não encontrada · Carteira</title>
      <div className="card auth-card">
        <h1>Página não encontrada</h1>
        <p className="muted">O endereço pode ter mudado ou não existir mais.</p>
        <Link to="/" className="button">
          Voltar ao início
        </Link>
      </div>
    </main>
  );
}

/** Erro inesperado ao renderizar uma rota: mostra uma saída em vez de uma tela em branco. */
export function RouteErrorPage() {
  const error = useRouteError();
  if (isRouteErrorResponse(error) && error.status === 404) return <NotFoundPage />;

  return (
    <main className="auth">
      <title>Erro · Carteira</title>
      <div className="card auth-card">
        <h1>Algo deu errado</h1>
        <p className="muted">Tente recarregar a página. Se continuar, volte mais tarde.</p>
        <button type="button" className="button" onClick={() => window.location.reload()}>
          Recarregar
        </button>
      </div>
    </main>
  );
}
