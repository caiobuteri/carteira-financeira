import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Fora do Docker, carrega o .env da raiz do repositório (ou um local, se existir).
// Variáveis já definidas no ambiente têm precedência sobre o arquivo.
for (const file of ['.env', '../../.env']) {
  if (existsSync(file)) process.loadEnvFile(file);
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // `prisma generate` não precisa de banco, por isso não usamos env() (que falharia sem a variável).
    url: process.env.DATABASE_URL,
  },
});
