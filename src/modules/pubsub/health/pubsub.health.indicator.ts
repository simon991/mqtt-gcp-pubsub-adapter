import { Injectable } from '@nestjs/common';
import { HealthIndicator, HealthIndicatorResult } from '@nestjs/terminus';
import { PubsubClientService } from '../services/pubsub-client.service';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '@/config/configuration';

@Injectable()
export class PubsubHealthIndicator extends HealthIndicator {
  constructor(
    private readonly client: PubsubClientService,
    private readonly configService: ConfigService<AppConfig>,
  ) {
    super();
  }

  async isHealthy(key = 'pubsub'): Promise<HealthIndicatorResult> {
    try {
      await this.client.checkHealth();
      const commandSubscription = this.configService.get('pubsubCommandSubscription', { infer: true });
      if (commandSubscription) {
        await this.client.checkSubscriptionsHealth([commandSubscription]);
      }
      return this.getStatus(key, true);
    } catch (error) {
      return this.getStatus(key, false, {
        message: (error as Error).message,
      });
    }
  }
}
