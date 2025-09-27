import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DeviceService } from './device.service';
import { DeviceRepository } from '../repositories/device.repository';
import { Device } from '../entities/device.entity';
import { CreateDeviceDto } from '../dto/create-device.dto';
import { UpdateDeviceDto } from '../dto/update-device.dto';
import { ResetPasswordDto } from '../dto/reset-password.dto';

describe('DeviceService', () => {
  let deviceService: DeviceService;
  let mockDeviceRepository: jest.Mocked<DeviceRepository>;

  beforeEach(async () => {
    mockDeviceRepository = {
      create: jest.fn(),
      findAll: jest.fn(),
      findById: jest.fn(),
      findByUsername: jest.fn(),
      findByDeviceName: jest.fn(),
      update: jest.fn(),
      remove: jest.fn(),
      resetPassword: jest.fn(),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeviceService,
        {
          provide: DeviceRepository,
          useValue: mockDeviceRepository,
        },
      ],
    }).compile();

    deviceService = module.get<DeviceService>(DeviceService);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('create', () => {
    const createDeviceDto: CreateDeviceDto = {
      deviceName: 'test-device',
      username: 'test-user',
      password: 'test-password',
    };

    it('should create a device successfully', async () => {
      const createdDevice = { id: 1, ...createDeviceDto } as Device;

      mockDeviceRepository.findByDeviceName.mockResolvedValue(null);
      mockDeviceRepository.findByUsername.mockResolvedValue(null);
      mockDeviceRepository.create.mockResolvedValue(createdDevice);

      const result = await deviceService.create(createDeviceDto);

      expect(mockDeviceRepository.findByDeviceName).toHaveBeenCalledWith('test-device');
      expect(mockDeviceRepository.findByUsername).toHaveBeenCalledWith('test-user');
      expect(mockDeviceRepository.create).toHaveBeenCalledWith(createDeviceDto);
      expect(result).toEqual(createdDevice);
    });

    it('should throw ConflictException when device name already exists', async () => {
      const existingDevice = { id: 2, deviceName: 'test-device' } as Device;
      mockDeviceRepository.findByDeviceName.mockResolvedValue(existingDevice);

      await expect(deviceService.create(createDeviceDto)).rejects.toThrow(ConflictException);
      expect(mockDeviceRepository.findByUsername).not.toHaveBeenCalled();
      expect(mockDeviceRepository.create).not.toHaveBeenCalled();
    });

    it('should throw ConflictException when username already exists', async () => {
      const existingDevice = { id: 2, username: 'test-user' } as Device;
      mockDeviceRepository.findByDeviceName.mockResolvedValue(null);
      mockDeviceRepository.findByUsername.mockResolvedValue(existingDevice);

      await expect(deviceService.create(createDeviceDto)).rejects.toThrow(ConflictException);
      expect(mockDeviceRepository.create).not.toHaveBeenCalled();
    });
  });

  describe('findAll', () => {
    it('should return paginated devices', async () => {
      const devices = [
        { id: 1, deviceName: 'device1' } as Device,
        { id: 2, deviceName: 'device2' } as Device,
      ];
      const total = 10;

      mockDeviceRepository.findAll.mockResolvedValue([devices, total]);

      const result = await deviceService.findAll(0, 5);

      expect(mockDeviceRepository.findAll).toHaveBeenCalledWith(0, 5);
      expect(result).toEqual({ devices, total });
    });
  });

  describe('findById', () => {
    it('should return device when found', async () => {
      const device = { id: 1, deviceName: 'test-device' } as Device;
      mockDeviceRepository.findById.mockResolvedValue(device);

      const result = await deviceService.findById(1);

      expect(mockDeviceRepository.findById).toHaveBeenCalledWith(1);
      expect(result).toEqual(device);
    });

    it('should throw NotFoundException when device not found', async () => {
      mockDeviceRepository.findById.mockResolvedValue(null);

      await expect(deviceService.findById(999)).rejects.toThrow(NotFoundException);
    });
  });

  describe('update', () => {
    const updateDeviceDto: UpdateDeviceDto = { isActive: false };

    it('should update device successfully', async () => {
      const existingDevice = { id: 1, deviceName: 'test-device', username: 'test-user' } as Device;
      const updatedDevice = { ...existingDevice, ...updateDeviceDto } as Device;

      mockDeviceRepository.findById.mockResolvedValue(existingDevice);
      mockDeviceRepository.update.mockResolvedValue(updatedDevice);

      const result = await deviceService.update(1, updateDeviceDto);

      expect(mockDeviceRepository.findById).toHaveBeenCalledWith(1);
      expect(mockDeviceRepository.update).toHaveBeenCalledWith(1, updateDeviceDto);
      expect(result).toEqual(updatedDevice);
    });

    it('should throw NotFoundException when device not found', async () => {
      mockDeviceRepository.findById.mockResolvedValue(null);

      await expect(deviceService.update(999, updateDeviceDto)).rejects.toThrow(NotFoundException);
      expect(mockDeviceRepository.update).not.toHaveBeenCalled();
    });

    it('should throw ConflictException when updating to existing username', async () => {
      const existingDevice = { id: 1, deviceName: 'test-device', username: 'old-user' } as Device;
      const conflictDevice = { id: 2, username: 'new-user' } as Device;
      const updateDto = { username: 'new-user' };

      mockDeviceRepository.findById.mockResolvedValue(existingDevice);
      mockDeviceRepository.findByUsername.mockResolvedValue(conflictDevice);

      await expect(deviceService.update(1, updateDto)).rejects.toThrow(ConflictException);
      expect(mockDeviceRepository.update).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should remove device successfully', async () => {
      const device = { id: 1, deviceName: 'test-device' } as Device;
      mockDeviceRepository.findById.mockResolvedValue(device);
      mockDeviceRepository.remove.mockResolvedValue(true);

      await deviceService.remove(1);

      expect(mockDeviceRepository.findById).toHaveBeenCalledWith(1);
      expect(mockDeviceRepository.remove).toHaveBeenCalledWith(1);
    });

    it('should throw NotFoundException when device not found', async () => {
      mockDeviceRepository.findById.mockResolvedValue(null);

      await expect(deviceService.remove(999)).rejects.toThrow(NotFoundException);
      expect(mockDeviceRepository.remove).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when removal fails', async () => {
      const device = { id: 1, deviceName: 'test-device' } as Device;
      mockDeviceRepository.findById.mockResolvedValue(device);
      mockDeviceRepository.remove.mockResolvedValue(false);

      await expect(deviceService.remove(1)).rejects.toThrow(NotFoundException);
    });
  });

  describe('resetPassword', () => {
    const resetPasswordDto: ResetPasswordDto = { newPassword: 'new-password-123' };

    it('should reset password successfully', async () => {
      const device = { id: 1, deviceName: 'test-device' } as Device;
      mockDeviceRepository.findById.mockResolvedValue(device);
      mockDeviceRepository.resetPassword.mockResolvedValue(true);

      await deviceService.resetPassword(1, resetPasswordDto);

      expect(mockDeviceRepository.findById).toHaveBeenCalledWith(1);
      expect(mockDeviceRepository.resetPassword).toHaveBeenCalledWith(1, 'new-password-123');
    });

    it('should throw NotFoundException when device not found', async () => {
      mockDeviceRepository.findById.mockResolvedValue(null);

      await expect(deviceService.resetPassword(999, resetPasswordDto)).rejects.toThrow(NotFoundException);
      expect(mockDeviceRepository.resetPassword).not.toHaveBeenCalled();
    });

    it('should throw NotFoundException when reset fails', async () => {
      const device = { id: 1, deviceName: 'test-device' } as Device;
      mockDeviceRepository.findById.mockResolvedValue(device);
      mockDeviceRepository.resetPassword.mockResolvedValue(false);

      await expect(deviceService.resetPassword(1, resetPasswordDto)).rejects.toThrow(NotFoundException);
    });
  });

  describe('validateCredentials', () => {
    it('should return device for valid credentials', async () => {
      const device = {
        id: 1,
        username: 'test-user',
        isActive: true,
        validatePassword: jest.fn().mockResolvedValue(true),
      } as any;

      mockDeviceRepository.findByUsername.mockResolvedValue(device);

      const result = await deviceService.validateCredentials('test-user', 'correct-password');

      expect(mockDeviceRepository.findByUsername).toHaveBeenCalledWith('test-user');
      expect(device.validatePassword).toHaveBeenCalledWith('correct-password');
      expect(result).toEqual(device);
    });

    it('should return null for invalid password', async () => {
      const device = {
        id: 1,
        username: 'test-user',
        isActive: true,
        validatePassword: jest.fn().mockResolvedValue(false),
      } as any;

      mockDeviceRepository.findByUsername.mockResolvedValue(device);

      const result = await deviceService.validateCredentials('test-user', 'wrong-password');

      expect(result).toBeNull();
    });

    it('should return null for inactive device', async () => {
      const device = {
        id: 1,
        username: 'test-user',
        isActive: false,
        validatePassword: jest.fn(),
      } as any;

      mockDeviceRepository.findByUsername.mockResolvedValue(device);

      const result = await deviceService.validateCredentials('test-user', 'password');

      expect(device.validatePassword).not.toHaveBeenCalled();
      expect(result).toBeNull();
    });

    it('should return null for non-existent user', async () => {
      mockDeviceRepository.findByUsername.mockResolvedValue(null);

      const result = await deviceService.validateCredentials('nonexistent', 'password');

      expect(result).toBeNull();
    });
  });
});