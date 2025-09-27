import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceModule } from '../device/device.module';
import { Device } from '../device/entities/device.entity';
import { MqttBrokerService } from './services/mqtt-broker.service';
import { MqttAuthService } from './services/mqtt-auth.service';
import { MqttAuthorizationService } from './services/mqtt-authorization.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Device]),
    DeviceModule,
  ],
  providers: [
    MqttBrokerService,
    MqttAuthService,
    MqttAuthorizationService,
  ],
  exports: [
    MqttBrokerService,
    MqttAuthService,
    MqttAuthorizationService,
  ],
})
export class MqttModule {}