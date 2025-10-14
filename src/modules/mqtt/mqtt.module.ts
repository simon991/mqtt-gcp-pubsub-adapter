import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceModule } from '../device/device.module';
import { Device } from '../device/entities/device.entity';
import { PubsubModule } from '../pubsub/pubsub.module';
import { MqttBrokerService } from './services/mqtt-broker.service';
import { MqttAuthService } from './services/mqtt-auth.service';
import { MqttAuthorizationService } from './services/mqtt-authorization.service';
import { MqttMessageTransformerService } from './services/mqtt-message-transformer.service';
import { MqttMessageForwarderService } from './services/mqtt-message-forwarder.service';
import { ConnectionRegistryService } from './services/connection-registry.service';
import { RedisHealthIndicator } from './services/redis-health.indicator';
import { InternalCommandController } from './controllers/internal-command.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([Device]),
    DeviceModule,
    forwardRef(() => PubsubModule),
  ],
  controllers: [InternalCommandController],
  providers: [
    MqttBrokerService,
    MqttAuthService,
    MqttAuthorizationService,
    MqttMessageTransformerService,
    MqttMessageForwarderService,
    ConnectionRegistryService,
    RedisHealthIndicator,
  ],
  exports: [
    MqttBrokerService,
    MqttAuthService,
    MqttAuthorizationService,
    MqttMessageTransformerService,
    MqttMessageForwarderService,
    ConnectionRegistryService,
    RedisHealthIndicator,
  ],
})
export class MqttModule {}