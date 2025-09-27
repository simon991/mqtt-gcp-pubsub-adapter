import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { HealthController } from './health.controller';
import { PubsubModule } from '../pubsub/pubsub.module';

@Module({
  imports: [TerminusModule, PubsubModule],
  controllers: [HealthController],
})
export class HealthModule {}