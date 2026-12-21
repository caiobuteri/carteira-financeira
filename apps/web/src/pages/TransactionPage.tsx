import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router';
import { walletApi } from '../api/endpoints';
import { asApiError, type ApiError } from '../api/http';
import type { MoneyMovement, Transaction } from '../api/types';
import { ErrorAlert, Spinner, SuccessAlert } from '../components/feedback';
import { Amount } from '../components/money';
import { formatDateTimeLong, STATUS_LABEL, transactionTitle } from '../lib/format';
import { useIntentKey } from '../lib/idempotency';
import { formatCents } from '../lib/money';
import { useResource } from '../lib/use-resource';

export function TransactionPage() {
  const { id = '' } = useParams();
  // key: trocar de transação (ex.: do estorno para a original) recomeça a tela do zero.
  return <TransactionDetails key={id} id={id} />;
}

/** Só quem enviou pode estornar, e só uma transferência ainda não estornada. Prazo e saldo, o backend confere. */
const isReversible = (transaction: Transaction) =>
  transaction.type === 'TRANSFER' && transaction.direction === 'debit' && transaction.status === 'COMPLETED';

function TransactionDetails({ id }: { id: string }) {
  const load = useCallback((signal: AbortSignal) => walletApi.transaction(id, signal), [id]);
  const { data: transaction, error, reload } = useResource(load);
  const [reversal, setReversal] = useState<MoneyMovement>();

  const handleReversed = (movement: MoneyMovement) => {
    setReversal(movement);
    reload();
  };

  return (
    <>
      <title>Transação · Carteira</title>
      <Link to="/extrato" className="back-link">
        ← Voltar ao extrato
      </Link>

      {reversal && (
        <SuccessAlert>
          Estorno concluído: {formatCents(reversal.transaction.amountCents)} voltaram para a sua carteira.
          Saldo atual: {formatCents(reversal.balanceCents)}.{' '}
          <Link to={`/transacoes/${reversal.transaction.id}`}>Ver o estorno</Link>
        </SuccessAlert>
      )}

      {!transaction ? (
        error ? (
          <ErrorAlert error={error} onRetry={reload} />
        ) : (
          <Spinner />
        )
      ) : (
        <>
          <section className="card receipt" aria-labelledby="transacao-titulo">
            <h1 id="transacao-titulo" className="receipt-title">
              {transactionTitle(transaction)}
            </h1>
            <p className="receipt-amount">
              <Amount cents={transaction.amountCents} direction={transaction.direction} />
            </p>
            <span className={`status status-${transaction.status.toLowerCase()}`}>
              {STATUS_LABEL[transaction.status]}
            </span>

            <dl className="details">
              {transaction.counterparty && (
                <div>
                  <dt>{transaction.direction === 'debit' ? 'Para' : 'De'}</dt>
                  <dd>{transaction.counterparty.name}</dd>
                </div>
              )}
              {transaction.description && (
                <div>
                  <dt>Mensagem</dt>
                  <dd>{transaction.description}</dd>
                </div>
              )}
              <div>
                <dt>Data</dt>
                <dd>{formatDateTimeLong(transaction.createdAt)}</dd>
              </div>
              {transaction.reversedAt && (
                <div>
                  <dt>Estornada em</dt>
                  <dd>{formatDateTimeLong(transaction.reversedAt)}</dd>
                </div>
              )}
              {transaction.reversesId && (
                <div>
                  <dt>Estorno de</dt>
                  <dd>
                    <Link to={`/transacoes/${transaction.reversesId}`}>Ver a transferência original</Link>
                  </dd>
                </div>
              )}
              <div>
                <dt>Identificador</dt>
                <dd>
                  <code>{transaction.id}</code>
                </dd>
              </div>
            </dl>
          </section>

          {isReversible(transaction) && (
            <ReversalCard transaction={transaction} onReversed={handleReversed} />
          )}
        </>
      )}
    </>
  );
}

function ReversalCard({
  transaction,
  onReversed,
}: {
  transaction: Transaction;
  onReversed: (movement: MoneyMovement) => void;
}) {
  const intent = useIntentKey();
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiError>();

  const reverse = () => {
    setSubmitting(true);
    setError(undefined);
    walletApi.reverse(transaction.id, intent.keyFor({ reversalOf: transaction.id })).then(
      (movement) => {
        intent.reset();
        onReversed(movement);
      },
      (reason: unknown) => {
        setError(asApiError(reason));
        setSubmitting(false);
      },
    );
  };

  return (
    <section className="card" aria-labelledby="estorno-titulo">
      <h2 id="estorno-titulo">Estornar esta transferência</h2>
      <p className="muted">
        O valor volta para a sua carteira. O estorno é feito uma única vez, dentro do prazo, e só se{' '}
        {transaction.counterparty?.name ?? 'o destinatário'} ainda tiver saldo para devolver.
      </p>
      {error && <ErrorAlert error={error} />}
      {confirming ? (
        <div className="actions">
          <button type="button" className="button button-danger" onClick={reverse} disabled={submitting}>
            {submitting ? 'Estornando…' : `Confirmar estorno de ${formatCents(transaction.amountCents)}`}
          </button>
          <button
            type="button"
            className="button button-ghost"
            onClick={() => setConfirming(false)}
            disabled={submitting}
          >
            Cancelar
          </button>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="button button-secondary" onClick={() => setConfirming(true)}>
            Solicitar estorno
          </button>
        </div>
      )}
    </section>
  );
}
