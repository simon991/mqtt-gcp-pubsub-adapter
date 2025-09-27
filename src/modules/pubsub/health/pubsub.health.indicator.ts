import { Injectable } from '@nestjs/common';
import { HealthIndicator, HealthIndicatorResult } from '@nestjs/terminus';
import { PubsubClientService } from '../services/pubsub-client.service';

@Injectable()
export class PubsubHealthIndicator extends HealthIndicator {
  constructor(private readonly client: PubsubClientService) {
    super();
  }

  async isHealthy(key = 'pubsub'): Promise<HealthIndicatorResult> {
    try {
      await this.client.checkHealth();
      return this.getStatus(key, true);
    } catch (error) {
      return this.getStatus(key, false, {
        message: (error as Error).message,
      });
    }
  }
}
