import { Injectable } from '@nestjs/common';
import { HealthIndicator, HealthIndicatorResult } from '@nestjs/terminus';
import { ConnectionRegistryService } from './connection-registry.service';

@Injectable()
export class RedisHealthIndicator extends HealthIndicator {
  constructor(private readonly connectionRegistry: ConnectionRegistryService) {
    super();
  }

  async isHealthy(key = 'redis'): Promise<HealthIndicatorResult> {
    try {
      // Perform a lightweight ping against Redis
      await this.connectionRegistry.ping();
      return this.getStatus(key, true);
    } catch (error) {
      return this.getStatus(key, false, {
        message: (error as Error).message,
      });
    }
  }
}
