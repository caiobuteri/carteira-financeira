import { walletApi } from '../api/endpoints';
import { EmptyState, ErrorAlert, Spinner } from '../components/feedback';
import { StatementRow } from '../components/money';
import { useCursorList } from '../lib/use-resource';

const PAGE_SIZE = 20;
const loadStatementPage = (cursor: string | null, signal: AbortSignal) =>
  walletApi.statement(cursor, PAGE_SIZE, signal);

export function StatementPage() {
  const statement = useCursorList(loadStatementPage);

  return (
    <>
      <title>Extrato · Carteira</title>
      <h1 className="page-title">Extrato</h1>
      <p className="muted page-subtitle">
        Cada linha é um lançamento do ledger, com o saldo logo depois dele. Do mais recente para o mais
        antigo.
      </p>

      <section className="card">
        {statement.loading ? (
          <Spinner />
        ) : statement.items.length === 0 && !statement.error ? (
          <EmptyState>Nenhuma movimentação ainda.</EmptyState>
        ) : (
          <ul className="rows">
            {statement.items.map((item) => (
              <StatementRow key={item.entryId} item={item} showBalance />
            ))}
          </ul>
        )}

        {statement.error && (
          <ErrorAlert
            error={statement.error}
            onRetry={statement.items.length > 0 ? statement.loadMore : statement.reload}
          />
        )}

        {statement.hasMore && !statement.loading && !statement.error && (
          <button
            type="button"
            className="button button-ghost button-block"
            onClick={statement.loadMore}
            disabled={statement.loadingMore}
          >
            {statement.loadingMore ? 'Carregando…' : 'Carregar mais'}
          </button>
        )}
      </section>
    </>
  );
}
