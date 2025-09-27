import { Device } from '../entities/device.entity';
import { CreateDeviceDto } from '../dto/create-device.dto';
import { UpdateDeviceDto } from '../dto/update-device.dto';

export interface IDeviceRepository {
  create(createDeviceDto: CreateDeviceDto): Promise<Device>;
  findAll(skip?: number, take?: number): Promise<[Device[], number]>;
  findById(id: number): Promise<Device | null>;
  findByUsername(username: string): Promise<Device | null>;
  findByDeviceName(deviceName: string): Promise<Device | null>;
  update(id: number, updateDeviceDto: UpdateDeviceDto): Promise<Device | null>;
  remove(id: number): Promise<boolean>;
  resetPassword(id: number, newPassword: string): Promise<boolean>;
}