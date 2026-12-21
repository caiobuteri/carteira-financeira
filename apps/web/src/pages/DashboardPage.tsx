import { Link } from 'react-router';
import { walletApi } from '../api/endpoints';
import { useCurrentUser } from '../auth/AuthContext';
import { EmptyState, ErrorAlert, Spinner } from '../components/feedback';
import { StatementRow } from '../components/money';
import { firstName } from '../lib/format';
import { formatCents } from '../lib/money';
import { useResource } from '../lib/use-resource';

const loadWallet = (signal: AbortSignal) => walletApi.wallet(signal);
const loadRecentActivity = (signal: AbortSignal) => walletApi.statement(null, 5, signal);

export function DashboardPage() {
  const user = useCurrentUser();
  const wallet = useResource(loadWallet);
  const recent = useResource(loadRecentActivity);

  return (
    <>
      <title>Início · Carteira</title>
      <h1 className="page-title">Olá, {firstName(user.name)}!</h1>

      <section className="card balance-card" aria-labelledby="saldo-titulo">
        <h2 id="saldo-titulo" className="balance-label">
          Saldo disponível
        </h2>
        {wallet.error ? (
          <ErrorAlert error={wallet.error} onRetry={wallet.reload} />
        ) : (
          <p className="balance">
            {wallet.data ? formatCents(wallet.data.balanceCents) : <span className="skeleton" />}
          </p>
        )}
        <div className="actions">
          <Link to="/transferir" className="button">
            Transferir
          </Link>
          <Link to="/depositar" className="button button-secondary">
            Depositar
          </Link>
        </div>
      </section>

      <section className="card" aria-labelledby="atividade-titulo">
        <div className="card-header">
          <h2 id="atividade-titulo">Atividade recente</h2>
          <Link to="/extrato">Ver extrato</Link>
        </div>
        {recent.error ? (
          <ErrorAlert error={recent.error} onRetry={recent.reload} />
        ) : !recent.data ? (
          <Spinner />
        ) : recent.data.items.length === 0 ? (
          <EmptyState>Nenhuma movimentação ainda.</EmptyState>
        ) : (
          <ul className="rows">
            {recent.data.items.map((item) => (
              <StatementRow key={item.entryId} item={item} />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
