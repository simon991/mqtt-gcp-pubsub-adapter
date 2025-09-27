import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PubSub } from '@google-cloud/pubsub';
import { AppConfig } from '@/config/configuration';
import { createPubsubConfig, PubsubConfig } from '@/config/pubsub.config';
import { PUBSUB_CLIENT, PUBSUB_CONFIG } from './constants/pubsub.constants';
import { PubsubCircuitBreakerService } from './services/pubsub-circuit-breaker.service';
import { PubsubClientService } from './services/pubsub-client.service';
import { PubsubHealthIndicator } from './health/pubsub.health.indicator';

@Module({
  imports: [ConfigModule],
  providers: [
    {
      provide: PUBSUB_CONFIG,
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig>): PubsubConfig => createPubsubConfig(configService),
    },
    {
      provide: PUBSUB_CLIENT,
      inject: [PUBSUB_CONFIG],
      useFactory: (config: PubsubConfig): PubSub => {
        if (config.emulatorHost && !process.env.PUBSUB_EMULATOR_HOST) {
          process.env.PUBSUB_EMULATOR_HOST = config.emulatorHost;
        }

        return new PubSub({
          projectId: config.projectId,
          ...(config.emulatorHost ? { apiEndpoint: config.emulatorHost } : {}),
        });
      },
    },
    PubsubCircuitBreakerService,
    PubsubClientService,
    PubsubHealthIndicator,
  ],
  exports: [PubsubClientService, PubsubHealthIndicator],
})
export class PubsubModule {}