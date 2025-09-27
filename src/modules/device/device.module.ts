import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DeviceController } from './controllers/device.controller';
import { DeviceService } from './services/device.service';
import { DeviceRepository } from './repositories/device.repository';
import { Device } from './entities/device.entity';
import { DeviceActivity } from './entities/device-activity.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Device, DeviceActivity])],
  controllers: [DeviceController],
  providers: [DeviceService, DeviceRepository],
  exports: [DeviceService, DeviceRepository],
})
export class DeviceModule {}