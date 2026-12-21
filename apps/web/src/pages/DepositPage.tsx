import { useState, type FormEvent } from 'react';
import { walletApi } from '../api/endpoints';
import { asApiError, type ApiError } from '../api/http';
import type { MoneyMovement } from '../api/types';
import { Field } from '../components/Field';
import { ErrorAlert, SuccessAlert } from '../components/feedback';
import { useIntentKey } from '../lib/idempotency';
import { formatCents, parseAmountToCents } from '../lib/money';

const QUICK_AMOUNTS = ['50,00', '100,00', '500,00'];

export function DepositPage() {
  const intent = useIntentKey();
  const [amount, setAmount] = useState('');
  const [fieldError, setFieldError] = useState<string>();
  const [apiError, setApiError] = useState<ApiError>();
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<MoneyMovement>();

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amountCents = parseAmountToCents(amount);
    if (amountCents === null || amountCents === 0) {
      setFieldError('Informe um valor válido, como 100,00.');
      return;
    }

    setFieldError(undefined);
    setApiError(undefined);
    setResult(undefined);
    setSubmitting(true);
    walletApi.deposit(amountCents, intent.keyFor({ amountCents })).then(
      (movement) => {
        intent.reset();
        setResult(movement);
        setAmount('');
        setSubmitting(false);
      },
      (reason: unknown) => {
        const error = asApiError(reason);
        setApiError(error);
        setFieldError(error.fieldMessage('amountCents'));
        setSubmitting(false);
      },
    );
  };

  return (
    <>
      <title>Depositar · Carteira</title>
      <h1 className="page-title">Depositar</h1>
      <p className="muted page-subtitle">
        Depósito simulado. Numa operação real, o dinheiro entraria por Pix ou boleto confirmado pelo banco;
        aqui ele sai de uma carteira de sistema, no mesmo lançamento em partida dobrada.
      </p>

      <form className="card form" onSubmit={handleSubmit} noValidate>
        {result && (
          <SuccessAlert>
            Depósito de {formatCents(result.transaction.amountCents)} concluído. Saldo atual:{' '}
            {formatCents(result.balanceCents)}.
          </SuccessAlert>
        )}
        {apiError && <ErrorAlert error={apiError} />}
        <Field
          label="Valor (R$)"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          error={fieldError}
        />
        <fieldset className="chips">
          <legend className="visually-hidden">Valores sugeridos</legend>
          {QUICK_AMOUNTS.map((value) => (
            <button key={value} type="button" className="chip" onClick={() => setAmount(value)}>
              R$ {value}
            </button>
          ))}
        </fieldset>
        <button type="submit" className="button button-block" disabled={submitting}>
          {submitting ? 'Depositando…' : 'Depositar'}
        </button>
      </form>
    </>
  );
}
