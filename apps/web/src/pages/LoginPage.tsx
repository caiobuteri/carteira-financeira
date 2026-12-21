import { useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { asApiError, type ApiError } from '../api/http';
import { useAuth } from '../auth/AuthContext';
import { Field } from '../components/Field';
import { ErrorAlert, SuccessAlert } from '../components/feedback';
import { AuthCard } from './AuthCard';

export function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  const signedUp = (location.state as { signedUp?: boolean } | null)?.signedUp === true;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<ApiError>();
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitting(true);
    setError(undefined);
    // No sucesso, o <GuestOnly> redireciona assim que a sessão vira "authenticated".
    login(email.trim(), password).catch((reason: unknown) => {
      setError(asApiError(reason));
      setSubmitting(false);
    });
  };

  return (
    <AuthCard
      title="Entrar"
      subtitle="Acesse sua carteira."
      footer={
        <>
          Ainda não tem conta? <Link to="/cadastro">Cadastre-se</Link>
        </>
      }
    >
      <title>Entrar · Carteira</title>
      <form className="form" onSubmit={handleSubmit}>
        {signedUp && !error && <SuccessAlert>Conta criada! Entre com seu e-mail e senha.</SuccessAlert>}
        {error && <ErrorAlert error={error} />}
        <Field
          label="E-mail"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <Field
          label="Senha"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <button type="submit" className="button button-block" disabled={submitting}>
          {submitting ? 'Entrando…' : 'Entrar'}
        </button>
      </form>
    </AuthCard>
  );
}
