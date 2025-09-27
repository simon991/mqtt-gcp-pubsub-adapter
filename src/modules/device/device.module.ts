import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceController } from './controllers/device.controller';
import { DeviceService } from './services/device.service';
import { DeviceRepository } from './repositories/device.repository';
import { DeviceActivityRepository } from './repositories/device-activity.repository';
import { DeviceActivityService } from './services/device-activity.service';
import { Device } from './entities/device.entity';
import { DeviceActivity } from './entities/device-activity.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Device, DeviceActivity])],
  controllers: [DeviceController],
  providers: [DeviceService, DeviceRepository, DeviceActivityRepository, DeviceActivityService],
  exports: [DeviceService, DeviceRepository, DeviceActivityService, DeviceActivityRepository],
})
export class DeviceModule {}