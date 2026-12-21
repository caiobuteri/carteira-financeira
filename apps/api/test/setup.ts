import { Logger } from '@nestjs/common';
import { z } from 'zod';

// O log do framework só polui a saída dos testes (nos E2E a aplicação usa o pino em nível silent).
Logger.overrideLogger(false);
// Mesmas mensagens de validação que a aplicação usa.
z.config(z.locales.ptBR());
