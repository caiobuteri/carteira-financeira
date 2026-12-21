import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module.js';
import { WalletModule } from '../wallet/wallet.module.js';
import { SignUpUseCase } from './application/sign-up.use-case.js';
import { SignUpController } from './http/sign-up.controller.js';

/** Orquestra o cadastro entre identidade e carteira, sem acoplar um módulo ao outro. */
@Module({
  imports: [IdentityModule, WalletModule],
  controllers: [SignUpController],
  providers: [SignUpUseCase],
})
export class OnboardingModule {}
