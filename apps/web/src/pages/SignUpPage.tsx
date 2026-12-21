import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { authApi } from '../api/endpoints';
import { asApiError, type ApiError } from '../api/http';
import type { SignUpInput } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { Field } from '../components/Field';
import { ErrorAlert } from '../components/feedback';
import { isValidCpf, maskCpf } from '../lib/cpf';
import { AuthCard } from './AuthCard';

type FormErrors = Partial<Record<keyof SignUpInput, string>>;

const EMPTY_FORM: SignUpInput = { name: '', email: '', cpf: '', password: '' };

/** Mesmas regras do backend, só para avisar antes do envio: quem decide é a API. */
function validate(form: SignUpInput): FormErrors {
  const errors: FormErrors = {};
  if (form.name.trim().length < 2) errors.name = 'Informe seu nome.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errors.email = 'Informe um e-mail válido.';
  if (!isValidCpf(form.cpf)) errors.cpf = 'CPF inválido. Confira os números.';
  if (form.password.length < 8) errors.password = 'Use pelo menos 8 caracteres.';
  return errors;
}

export function SignUpPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState<SignUpInput>(EMPTY_FORM);
  const [errors, setErrors] = useState<FormErrors>({});
  const [apiError, setApiError] = useState<ApiError>();
  const [submitting, setSubmitting] = useState(false);

  const update = (field: keyof SignUpInput) => (event: ChangeEvent<HTMLInputElement>) => {
    const value = field === 'cpf' ? maskCpf(event.target.value) : event.target.value;
    setForm((current) => ({ ...current, [field]: value }));
  };

  const signUp = async (input: SignUpInput) => {
    try {
      await authApi.signUp(input);
    } catch (reason) {
      const error = asApiError(reason);
      setApiError(error);
      setErrors({
        name: error.fieldMessage('name'),
        email: error.fieldMessage('email'),
        cpf: error.fieldMessage('cpf'),
        password: error.fieldMessage('password'),
      });
      setSubmitting(false);
      return;
    }

    try {
      // Conta criada: entra direto. O <GuestOnly> leva para o início.
      await login(input.email, input.password);
    } catch {
      // Login automático falhou (ex.: limite de tentativas): segue pelo login manual.
      void navigate('/entrar', { replace: true, state: { signedUp: true } });
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const input = { ...form, name: form.name.trim(), email: form.email.trim() };
    const validation = validate(input);
    setErrors(validation);
    setApiError(undefined);
    if (Object.keys(validation).length > 0) return;

    setSubmitting(true);
    void signUp(input);
  };

  return (
    <AuthCard
      title="Criar conta"
      subtitle="Ganhe um bônus de boas-vindas ao se cadastrar."
      footer={
        <>
          Já tem conta? <Link to="/entrar">Entrar</Link>
        </>
      }
    >
      <title>Criar conta · Carteira</title>
      <form className="form" onSubmit={handleSubmit} noValidate>
        {apiError && <ErrorAlert error={apiError} />}
        <Field
          label="Nome completo"
          autoComplete="name"
          maxLength={120}
          value={form.name}
          onChange={update('name')}
          error={errors.name}
        />
        <Field
          label="E-mail"
          type="email"
          autoComplete="email"
          maxLength={254}
          value={form.email}
          onChange={update('email')}
          error={errors.email}
        />
        <Field
          label="CPF"
          inputMode="numeric"
          placeholder="000.000.000-00"
          value={form.cpf}
          onChange={update('cpf')}
          error={errors.cpf}
          hint="Guardado criptografado. Outras pessoas podem usá-lo para enviar dinheiro a você."
        />
        <Field
          label="Senha"
          type="password"
          autoComplete="new-password"
          maxLength={128}
          value={form.password}
          onChange={update('password')}
          error={errors.password}
          hint="Mínimo de 8 caracteres. Uma frase longa é mais segura que símbolos."
        />
        <button type="submit" className="button button-block" disabled={submitting}>
          {submitting ? 'Criando conta…' : 'Criar conta'}
        </button>
      </form>
    </AuthCard>
  );
}
