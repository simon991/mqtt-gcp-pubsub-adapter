import { Module, forwardRef } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { PubSub } from '@google-cloud/pubsub';
import { AppConfig } from '@/config/configuration';
import { createPubsubConfig } from '@/config/pubsub.config';
import type { PubsubConfig } from '@/config/pubsub.config';
import { PUBSUB_CLIENT, PUBSUB_CONFIG } from './constants/pubsub.constants';
import { PubsubCircuitBreakerService } from './services/pubsub-circuit-breaker.service';
import { PubsubClientService } from './services/pubsub-client.service';
import { PubsubHealthIndicator } from './health/pubsub.health.indicator';
import { MqttModule } from '../mqtt/mqtt.module';
import { DeviceModule } from '../device/device.module';
import { CommandDistributorService } from './services/command-distributor.service';

@Module({
  imports: [ConfigModule, DeviceModule, forwardRef(() => MqttModule)],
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
        if (config.emulatorHost) {
          if (!process.env.PUBSUB_EMULATOR_HOST) {
            process.env.PUBSUB_EMULATOR_HOST = config.emulatorHost;
          }
          process.env.GOOGLE_CLOUD_PROJECT = config.projectId;
          process.env.GCLOUD_PROJECT = config.projectId;
          process.env.GOOGLE_AUTH_DISABLE_ISGCE = '1';
          process.env.GOOGLE_CLOUD_DISABLE_METADATA = '1';
          process.env.NO_GCE_CHECK = '1';
          process.env.METADATA_SERVER_DETECTION = 'none';
          if (!process.env.GOOGLE_CLOUD_UNIVERSE_DOMAIN) {
            process.env.GOOGLE_CLOUD_UNIVERSE_DOMAIN = 'googleapis.com';
          }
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
    CommandDistributorService,
  ],
  exports: [PubsubClientService, PubsubHealthIndicator, CommandDistributorService],
})
export class PubsubModule {}