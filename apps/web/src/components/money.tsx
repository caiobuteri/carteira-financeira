import { Link } from 'react-router';
import type { Direction, StatementItem } from '../api/types';
import { formatDateTime, transactionTitle } from '../lib/format';
import { formatCents } from '../lib/money';

/** Valor com sinal e cor pelo sentido: entrada em verde, saída em vermelho. */
export function Amount({ cents, direction }: { cents: number; direction: Direction }) {
  const sign = direction === 'credit' ? '+' : '−';
  return (
    <span className={`amount amount-${direction}`}>
      {sign} {formatCents(cents)}
    </span>
  );
}

/** Uma linha do extrato: cada lançamento do ledger que tocou a carteira. */
export function StatementRow({ item, showBalance = false }: { item: StatementItem; showBalance?: boolean }) {
  const details = [item.counterparty?.name, item.description].filter(Boolean).join(' · ');

  return (
    <li>
      <Link to={`/transacoes/${item.transactionId}`} className="row">
        <span className={`row-icon row-icon-${item.direction}`} aria-hidden="true">
          {item.direction === 'credit' ? '↓' : '↑'}
        </span>
        <span className="row-main">
          <span className="row-title">
            {transactionTitle(item)}
            {item.status === 'REVERSED' && <span className="badge">Estornada</span>}
          </span>
          {details && <span className="row-sub">{details}</span>}
        </span>
        <span className="row-end">
          <Amount cents={item.amountCents} direction={item.direction} />
          <span className="row-sub">
            {showBalance
              ? `Saldo ${formatCents(item.balanceAfterCents)} · ${formatDateTime(item.createdAt)}`
              : formatDateTime(item.createdAt)}
          </span>
        </span>
      </Link>
    </li>
  );
}
