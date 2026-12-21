import { z } from 'zod';
import type { SessionTokens } from '../application/session-issuer.js';
import type { UserProfile } from '../application/use-cases/get-profile.use-case.js';
import { Cpf } from '../domain/cpf.js';

// ---------- Campos reutilizados (o onboarding usa os mesmos no cadastro) ----------

export const nameField = z.string().trim().min(2).max(120).meta({ example: 'Maria Silva' });

export const emailField = z.email().max(254).meta({ example: 'maria@example.com' });

export const cpfField = z
  .string()
  .max(14)
  .refine((value) => Cpf.isValid(value), { error: 'CPF inválido' })
  .meta({ description: 'Com ou sem pontuação.', example: '529.982.247-25' });

/** Sem regras de composição, como recomenda o NIST (SP 800-63B); o máximo evita DoS no hash. */
export const passwordField = z.string().min(8).max(128).meta({ example: 'uma senha longa' });

// ---------- Requisições ----------

export const loginRequestSchema = z
  .strictObject({
    email: z.string().trim().min(3).max(254).meta({ example: 'maria@example.com' }),
    password: z.string().min(1).max(128).meta({ example: 'uma senha longa' }),
  })
  .meta({ id: 'LoginRequest' });

export type LoginRequest = z.infer<typeof loginRequestSchema>;

// ---------- Respostas ----------

export const accessTokenResponseSchema = z
  .object({
    accessToken: z.string().meta({ description: 'JWT para o header Authorization: Bearer.' }),
    tokenType: z.literal('Bearer'),
    expiresIn: z.int().meta({ description: 'Validade do access token, em segundos.', example: 900 }),
  })
  .meta({
    id: 'AccessToken',
    description: 'O refresh token não aparece no corpo: vai num cookie httpOnly.',
  });

export type AccessTokenResponse = z.infer<typeof accessTokenResponseSchema>;

export const userProfileResponseSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    cpf: z.string().meta({ description: 'Sempre mascarado.', example: '***.982.247-**' }),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'UserProfile' });

export type UserProfileResponse = z.infer<typeof userProfileResponseSchema>;

// ---------- Presenters ----------

export function presentAccessToken(session: SessionTokens): AccessTokenResponse {
  return {
    accessToken: session.accessToken,
    tokenType: 'Bearer',
    expiresIn: session.accessTokenExpiresIn,
  };
}

export function presentProfile(profile: UserProfile): UserProfileResponse {
  return {
    id: profile.id,
    name: profile.name,
    email: profile.email,
    cpf: profile.maskedCpf,
    createdAt: profile.createdAt.toISOString(),
  };
}
