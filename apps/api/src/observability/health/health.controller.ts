import { Controller, Get, VERSION_NEUTRAL } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { HealthCheck, HealthCheckService } from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../../shared/http/auth.js';
import { DatabaseHealthIndicator } from './database.health.js';

/** Probes de orquestrador (Docker/Kubernetes): públicos e fora do rate limit. */
@ApiTags('Health')
@Public()
@SkipThrottle()
@Controller({ path: 'health', version: VERSION_NEUTRAL })
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly database: DatabaseHealthIndicator,
  ) {}

  /**
   * Liveness: o processo está respondendo. Não consulta dependências de propósito:
   * se o banco oscilar, reiniciar a API não resolve e só piora (restart em cascata).
   */
  @Get('live')
  @HealthCheck()
  @ApiOperation({ summary: 'Liveness: o processo está de pé' })
  live() {
    return this.health.check([]);
  }

  /** Readiness: pode receber tráfego (banco acessível). */
  @Get('ready')
  @HealthCheck()
  @ApiOperation({ summary: 'Readiness: dependências acessíveis' })
  ready() {
    return this.health.check([() => this.database.isHealthy('database')]);
  }
}
