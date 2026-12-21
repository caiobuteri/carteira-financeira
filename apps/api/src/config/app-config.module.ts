import { Global, Module } from '@nestjs/common';
import { AppConfig } from './app-config.js';
import { validateEnv } from './env.schema.js';
import { loadEnvFiles } from './load-env-files.js';

/** Arquivos lidos ao rodar fora do Docker: um .env local do app e o .env da raiz do repositório. */
const LOCAL_ENV_FILES = ['.env', '../../.env'];

@Global()
@Module({
  providers: [
    {
      provide: AppConfig,
      useFactory: (): AppConfig => {
        // Nos testes, cada suíte define o próprio ambiente explicitamente.
        if (process.env.NODE_ENV !== 'test') loadEnvFiles(LOCAL_ENV_FILES);
        return new AppConfig(validateEnv(process.env));
      },
    },
  ],
  exports: [AppConfig],
})
export class AppConfigModule {}
