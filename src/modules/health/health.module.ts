import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller';
import { PubsubModule } from '../pubsub/pubsub.module';
import { MqttModule } from '../mqtt/mqtt.module';

@Module({
  imports: [TerminusModule, PubsubModule, MqttModule],
  controllers: [HealthController],
})
export class HealthModule {}