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

@Module({
  imports: [
    TypeOrmModule.forFeature([Device]),
    DeviceModule,
    forwardRef(() => PubsubModule),
  ],
  providers: [
    MqttBrokerService,
    MqttAuthService,
    MqttAuthorizationService,
    MqttMessageTransformerService,
    MqttMessageForwarderService,
  ],
  exports: [
    MqttBrokerService,
    MqttAuthService,
    MqttAuthorizationService,
    MqttMessageTransformerService,
    MqttMessageForwarderService,
  ],
})
export class MqttModule {}