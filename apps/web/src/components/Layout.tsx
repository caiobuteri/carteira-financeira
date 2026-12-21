import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { asApiError, type ApiError } from '../api/http';
import { useAuth, useCurrentUser } from '../auth/AuthContext';
import { firstName } from '../lib/format';
import { UnreadCountProvider, useUnreadCount } from '../notifications/unread-count';
import { ErrorAlert } from './feedback';

export function Layout() {
  return (
    <UnreadCountProvider>
      <a href="#conteudo" className="skip-link">
        Pular para o conteúdo
      </a>
      <Header />
      <main id="conteudo" className="container">
        <Outlet />
      </main>
    </UnreadCountProvider>
  );
}

function Header() {
  const user = useCurrentUser();
  const { logout } = useAuth();
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState<ApiError>();

  const handleLogout = () => {
    setLeaving(true);
    setError(undefined);
    logout().catch((reason: unknown) => {
      setError(asApiError(reason));
      setLeaving(false);
    });
  };

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          Carteira
        </Link>

        <nav aria-label="Principal" className="nav">
          <NavLink to="/" end>
            Início
          </NavLink>
          <NavLink to="/extrato">Extrato</NavLink>
          <NavLink to="/transferir">Transferir</NavLink>
          <NavLink to="/depositar">Depositar</NavLink>
          <NotificationsLink />
        </nav>

        <div className="account">
          <span className="account-name" title={user.email}>
            {firstName(user.name)}
          </span>
          <button
            type="button"
            className="button button-small button-ghost"
            onClick={handleLogout}
            disabled={leaving}
          >
            {leaving ? 'Saindo…' : 'Sair'}
          </button>
        </div>
      </div>
      {error && (
        <div className="container">
          <ErrorAlert error={error} />
        </div>
      )}
    </header>
  );
}

function NotificationsLink() {
  const { count } = useUnreadCount();
  const label = count > 0 ? `Notificações, ${count} não lida${count > 1 ? 's' : ''}` : 'Notificações';

  return (
    <NavLink to="/notificacoes" aria-label={label}>
      Notificações
      {count > 0 && (
        <span className="nav-badge" aria-hidden="true">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </NavLink>
  );
}
