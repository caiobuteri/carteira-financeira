import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { walletApi } from '../api/endpoints';
import { asApiError, type ApiError } from '../api/http';
import type { MoneyMovement, TransferInput } from '../api/types';
import { Field } from '../components/Field';
import { ErrorAlert, SuccessAlert } from '../components/feedback';
import { useIntentKey } from '../lib/idempotency';
import { formatCents, parseAmountToCents } from '../lib/money';
import { useResource } from '../lib/use-resource';

interface TransferForm {
  readonly recipient: string;
  readonly amount: string;
  readonly description: string;
}

type FormErrors = Partial<Record<keyof TransferForm, string>>;

/** Preencher → conferir → enviado. Dinheiro não sai sem uma confirmação explícita. */
type Step =
  | { readonly name: 'edit' }
  | { readonly name: 'review'; readonly input: TransferInput }
  | { readonly name: 'done'; readonly input: TransferInput; readonly result: MoneyMovement };

const EMPTY_FORM: TransferForm = { recipient: '', amount: '', description: '' };

const loadWallet = (signal: AbortSignal) => walletApi.wallet(signal);

/** Erro sem resposta conclusiva (rede, 5xx): a transferência pode ter acontecido ou não. */
const isInconclusive = (error: ApiError) => error.status === 0 || error.status >= 500;

export function TransferPage() {
  const wallet = useResource(loadWallet);
  const intent = useIntentKey();
  const [form, setForm] = useState<TransferForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [step, setStep] = useState<Step>({ name: 'edit' });
  const [submitting, setSubmitting] = useState(false);
  const [apiError, setApiError] = useState<ApiError>();

  const balance = wallet.data?.balanceCents;

  const update = (field: keyof TransferForm) => (value: string) =>
    setForm((current) => ({ ...current, [field]: value }));

  const review = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const amountCents = parseAmountToCents(form.amount);
    const validation: FormErrors = {};

    if (form.recipient.trim().length < 3)
      validation.recipient = 'Informe o e-mail ou o CPF de quem vai receber.';
    if (amountCents === null) validation.amount = 'Informe um valor válido, como 25,50.';
    else if (amountCents === 0) validation.amount = 'O valor precisa ser maior que zero.';
    else if (balance !== undefined && amountCents > balance) {
      validation.amount = `Saldo insuficiente. Disponível: ${formatCents(balance)}.`;
    }

    setErrors(validation);
    setApiError(undefined);
    if (amountCents === null || Object.keys(validation).length > 0) return;

    setStep({
      name: 'review',
      input: {
        recipient: form.recipient.trim(),
        amountCents,
        description: form.description.trim() || undefined,
      },
    });
  };

  const confirm = (input: TransferInput) => {
    setSubmitting(true);
    setApiError(undefined);
    // Mesmos dados, mesma chave: repetir depois de um timeout não transfere duas vezes.
    walletApi.transfer(input, intent.keyFor(input)).then(
      (result) => {
        intent.reset();
        setSubmitting(false);
        setStep({ name: 'done', input, result });
      },
      (reason: unknown) => {
        const error = asApiError(reason);
        setApiError(error);
        setSubmitting(false);
        if (isInconclusive(error)) return; // Fica na confirmação: tentar de novo reaproveita a chave.

        // Recusa do servidor (saldo, destinatário, limite): volta para corrigir.
        setErrors({
          recipient: error.fieldMessage('recipient'),
          amount: error.fieldMessage('amountCents'),
          description: error.fieldMessage('description'),
        });
        setStep({ name: 'edit' });
        wallet.reload();
      },
    );
  };

  const startOver = () => {
    setForm(EMPTY_FORM);
    setErrors({});
    setApiError(undefined);
    setStep({ name: 'edit' });
    wallet.reload();
  };

  return (
    <>
      <title>Transferir · Carteira</title>
      <h1 className="page-title">Transferir</h1>

      {step.name === 'edit' && (
        <form className="card form" onSubmit={review} noValidate>
          {apiError && <ErrorAlert error={apiError} />}
          <Field
            label="Para"
            autoComplete="off"
            spellCheck={false}
            maxLength={254}
            placeholder="E-mail ou CPF"
            value={form.recipient}
            onChange={(event) => update('recipient')(event.target.value)}
            error={errors.recipient}
            hint="Como uma chave Pix: o e-mail ou o CPF da conta de destino."
          />
          <Field
            label="Valor (R$)"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0,00"
            value={form.amount}
            onChange={(event) => update('amount')(event.target.value)}
            error={errors.amount}
            hint={balance === undefined ? undefined : `Disponível: ${formatCents(balance)}`}
          />
          <Field
            label="Mensagem (opcional)"
            maxLength={140}
            value={form.description}
            onChange={(event) => update('description')(event.target.value)}
            error={errors.description}
          />
          <button type="submit" className="button button-block">
            Continuar
          </button>
        </form>
      )}

      {step.name === 'review' && (
        <section className="card" aria-labelledby="revisao-titulo">
          <h2 id="revisao-titulo">Confira antes de enviar</h2>
          <dl className="details">
            <div>
              <dt>Para</dt>
              <dd>{step.input.recipient}</dd>
            </div>
            <div>
              <dt>Valor</dt>
              <dd className="strong">{formatCents(step.input.amountCents)}</dd>
            </div>
            {step.input.description && (
              <div>
                <dt>Mensagem</dt>
                <dd>{step.input.description}</dd>
              </div>
            )}
            {balance !== undefined && (
              <div>
                <dt>Saldo depois</dt>
                <dd>{formatCents(balance - step.input.amountCents)}</dd>
              </div>
            )}
          </dl>
          {apiError && <ErrorAlert error={apiError} />}
          <div className="actions">
            <button
              type="button"
              className="button"
              onClick={() => confirm(step.input)}
              disabled={submitting}
            >
              {submitting ? 'Enviando…' : apiError ? 'Tentar de novo' : 'Confirmar transferência'}
            </button>
            <button
              type="button"
              className="button button-ghost"
              onClick={() => setStep({ name: 'edit' })}
              disabled={submitting}
            >
              Voltar
            </button>
          </div>
        </section>
      )}

      {step.name === 'done' && (
        <section className="card receipt" aria-labelledby="enviado-titulo">
          <SuccessAlert>
            <span id="enviado-titulo">Transferência enviada!</span>
          </SuccessAlert>
          <p className="receipt-amount">{formatCents(step.result.transaction.amountCents)}</p>
          <p>
            para <strong>{step.result.transaction.counterparty?.name ?? step.input.recipient}</strong>
          </p>
          <dl className="details">
            {step.result.transaction.description && (
              <div>
                <dt>Mensagem</dt>
                <dd>{step.result.transaction.description}</dd>
              </div>
            )}
            <div>
              <dt>Seu saldo agora</dt>
              <dd>{formatCents(step.result.balanceCents)}</dd>
            </div>
          </dl>
          <div className="actions">
            <Link to={`/transacoes/${step.result.transaction.id}`} className="button button-secondary">
              Ver comprovante
            </Link>
            <button type="button" className="button" onClick={startOver}>
              Nova transferência
            </button>
          </div>
        </section>
      )}
    </>
  );
}
