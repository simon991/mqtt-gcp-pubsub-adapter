import { Controller, Get } from '@nestjs/common';
import { HealthCheck, HealthCheckService, TypeOrmHealthIndicator } from '@nestjs/terminus';
import { PubsubHealthIndicator } from '../pubsub/health/pubsub.health.indicator';
import { RedisHealthIndicator } from '../mqtt/services/redis-health.indicator';

@Controller('health')
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly db: TypeOrmHealthIndicator,
    private readonly pubsub: PubsubHealthIndicator,
    private readonly redis: RedisHealthIndicator,
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([
      () => this.db.pingCheck('database'),
      () => this.pubsub.isHealthy(),
      () => this.redis.isHealthy(),
    ]);
  }
}