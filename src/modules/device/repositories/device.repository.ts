import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Device } from '../entities/device.entity';
import { CreateDeviceDto } from '../dto/create-device.dto';
import { UpdateDeviceDto } from '../dto/update-device.dto';
import { IDeviceRepository } from '../interfaces/device-repository.interface';
import * as bcrypt from 'bcryptjs';

const PASSWORD_SALT_ROUNDS = 12;

@Injectable()
export class DeviceRepository implements IDeviceRepository {
  constructor(
    @InjectRepository(Device)
    private readonly deviceRepository: Repository<Device>,
  ) {}

  private async hashPlaintextPassword(password: string): Promise<string> {
    return bcrypt.hash(password, PASSWORD_SALT_ROUNDS);
  }

  async create(createDeviceDto: CreateDeviceDto): Promise<Device> {
    const newDevice = this.deviceRepository.create({
      deviceName: createDeviceDto.deviceName,
      username: createDeviceDto.username,
    });

    if (createDeviceDto.password) {
      newDevice.passwordHash = await this.hashPlaintextPassword(createDeviceDto.password);
    }

    return this.deviceRepository.save(newDevice);
  }

  async findAll(skip = 0, take = 10): Promise<[Device[], number]> {
    return this.deviceRepository.findAndCount({
      skip,
      take,
      order: { createdAt: 'DESC' },
    });
  }

  async findById(id: number): Promise<Device | null> {
    return this.deviceRepository.findOne({ where: { id } });
  }

  async findByUsername(username: string): Promise<Device | null> {
    return this.deviceRepository.findOne({ where: { username } });
  }

  async findByDeviceName(deviceName: string): Promise<Device | null> {
    return this.deviceRepository.findOne({ where: { deviceName } });
  }

  async update(id: number, updateDeviceDto: UpdateDeviceDto): Promise<Device | null> {
    const device = await this.findById(id);
    if (!device) {
      return null;
    }

    const { password, ...rest } = updateDeviceDto;
    Object.assign(device, rest);

    if (password) {
      device.passwordHash = await this.hashPlaintextPassword(password);
      delete device.password;
    }
    return this.deviceRepository.save(device);
  }

  async remove(id: number): Promise<boolean> {
    const result = await this.deviceRepository.softDelete(id);
    return (result.affected ?? 0) > 0;
  }

  async resetPassword(id: number, newPassword: string): Promise<boolean> {
    const device = await this.findById(id);
    if (!device) {
      return false;
    }

    device.passwordHash = await this.hashPlaintextPassword(newPassword);
    delete device.password;
    await this.deviceRepository.save(device);
    return true;
  }
}