import { Injectable, ConflictException, NotFoundException, Logger } from '@nestjs/common';
import { CreateDeviceDto } from '../dto/create-device.dto';
import { UpdateDeviceDto } from '../dto/update-device.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';
import { DeviceRepository } from '../repositories/device.repository';
import { Device } from '../entities/device.entity';
import { DeviceLookupCacheService } from './device-lookup-cache.service';

@Injectable()
export class DeviceService {
  private readonly logger = new Logger(DeviceService.name);

  constructor(
    private readonly deviceRepository: DeviceRepository,
    private readonly deviceLookupCache: DeviceLookupCacheService,
  ) {}

  async create(createDeviceDto: CreateDeviceDto): Promise<Device> {
    this.logger.log(`Creating device: ${createDeviceDto.deviceName}`);

    // Check for existing device name
    const existingDeviceName = await this.deviceRepository.findByDeviceName(
      createDeviceDto.deviceName,
    );
    if (existingDeviceName) {
      throw new ConflictException('Device name already exists');
    }

    // Check for existing username
    const existingUsername = await this.deviceRepository.findByUsername(
      createDeviceDto.username,
    );
    if (existingUsername) {
      throw new ConflictException('Username already exists');
    }

    try {
      const device = await this.deviceRepository.create(createDeviceDto);
      this.logger.log(`Device created successfully: ${device.deviceName} (ID: ${device.id})`);
      this.deviceLookupCache.cacheDevice(device);
      return device;
    } catch (error) {
      this.logger.error(`Failed to create device: ${createDeviceDto.deviceName}`, error);
      throw error;
    }
  }

  async findAll(skip?: number, take?: number): Promise<{ devices: Device[]; total: number }> {
    const [devices, total] = await this.deviceRepository.findAll(skip, take);
    return { devices, total };
  }

  async findById(id: number): Promise<Device> {
    const device = await this.deviceRepository.findById(id);
    if (!device) {
      throw new NotFoundException(`Device with ID ${id} not found`);
    }
    return device;
  }

  async findByUsername(username: string): Promise<Device | null> {
    const cached = this.deviceLookupCache.getByUsername(username);
    if (cached !== undefined) {
      return cached;
    }

    const device = await this.deviceRepository.findByUsername(username);
    if (device) {
      this.deviceLookupCache.cacheDevice(device);
    } else {
      this.deviceLookupCache.cacheNullForUsername(username);
    }

    return device;
  }

  async findByDeviceName(deviceName: string): Promise<Device | null> {
    const cached = this.deviceLookupCache.getByDeviceName(deviceName);
    if (cached !== undefined) {
      return cached;
    }

    const device = await this.deviceRepository.findByDeviceName(deviceName);
    if (device) {
      this.deviceLookupCache.cacheDevice(device);
    } else {
      this.deviceLookupCache.cacheNullForDeviceName(deviceName);
    }

    return device;
  }

  async update(id: number, updateDeviceDto: UpdateDeviceDto): Promise<Device> {
    // Check if device exists
    const existingDevice = await this.deviceRepository.findById(id);
    if (!existingDevice) {
      throw new NotFoundException(`Device with ID ${id} not found`);
    }

    // Check for username conflicts if username is being updated
    if (updateDeviceDto.username && updateDeviceDto.username !== existingDevice.username) {
      const existingUsername = await this.deviceRepository.findByUsername(
        updateDeviceDto.username,
      );
      if (existingUsername) {
        throw new ConflictException('Username already exists');
      }
    }

    // Check for device name conflicts if device name is being updated
    if (updateDeviceDto.deviceName && updateDeviceDto.deviceName !== existingDevice.deviceName) {
      const existingDeviceName = await this.deviceRepository.findByDeviceName(
        updateDeviceDto.deviceName,
      );
      if (existingDeviceName) {
        throw new ConflictException('Device name already exists');
      }
    }

    const updatedDevice = await this.deviceRepository.update(id, updateDeviceDto);
    if (!updatedDevice) {
      throw new NotFoundException(`Device with ID ${id} not found`);
    }

    this.logger.log(`Device updated successfully: ${updatedDevice.deviceName} (ID: ${id})`);
    this.deviceLookupCache.invalidateDevice(existingDevice);
    this.deviceLookupCache.cacheDevice(updatedDevice);
    return updatedDevice;
  }

  async remove(id: number): Promise<void> {
    const device = await this.deviceRepository.findById(id);
    if (!device) {
      throw new NotFoundException(`Device with ID ${id} not found`);
    }

    const removed = await this.deviceRepository.remove(id);
    if (!removed) {
      throw new NotFoundException(`Device with ID ${id} not found`);
    }

    this.logger.log(`Device removed successfully: ${device.deviceName} (ID: ${id})`);
    this.deviceLookupCache.invalidateDevice(device);
  }

  async resetPassword(id: number, resetPasswordDto: ResetPasswordDto): Promise<void> {
    const device = await this.deviceRepository.findById(id);
    if (!device) {
      throw new NotFoundException(`Device with ID ${id} not found`);
    }

    const success = await this.deviceRepository.resetPassword(id, resetPasswordDto.newPassword);
    if (!success) {
      throw new NotFoundException(`Device with ID ${id} not found`);
    }

    this.logger.log(`Password reset successfully for device: ${device.deviceName} (ID: ${id})`);
    this.deviceLookupCache.invalidateDevice(device);
  }

  async validateCredentials(username: string, password: string): Promise<Device | null> {
    const device = await this.findByUsername(username);
    if (!device || !device.isActive) {
      return null;
    }

    const isValid = await device.validatePassword(password);
    if (!isValid) {
      return null;
    }

    // Cache the device again to refresh TTL after successful auth
    this.deviceLookupCache.cacheDevice(device);
    return device;
  }
}