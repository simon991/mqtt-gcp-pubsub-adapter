import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository, UpdateResult } from 'typeorm';
import { DeviceRepository } from './device.repository';
import { Device } from '../entities/device.entity';
import { CreateDeviceDto } from '../dto/create-device.dto';
import { UpdateDeviceDto } from '../dto/update-device.dto';
import * as bcrypt from 'bcryptjs';

jest.mock('bcryptjs');

describe('DeviceRepository', () => {
  let deviceRepository: DeviceRepository;
  let mockTypeOrmRepository: jest.Mocked<Repository<Device>>;

  beforeEach(async () => {
    (bcrypt.hash as jest.Mock).mockResolvedValue('hashed-password');

    mockTypeOrmRepository = {
      create: jest.fn(),
      save: jest.fn(),
      findAndCount: jest.fn(),
      findOne: jest.fn(),
      softDelete: jest.fn(),
    } as any;

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeviceRepository,
        {
          provide: getRepositoryToken(Device),
          useValue: mockTypeOrmRepository,
        },
      ],
    }).compile();

    deviceRepository = module.get<DeviceRepository>(DeviceRepository);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('create', () => {
    it('should create and save a new device', async () => {
      const createDeviceDto: CreateDeviceDto = {
        deviceName: 'test-device',
        username: 'test-user',
        password: 'test-password',
      };

      const mockDevice = {
        id: 1,
        deviceName: createDeviceDto.deviceName,
        username: createDeviceDto.username,
      } as Device;
      mockTypeOrmRepository.create.mockReturnValue(mockDevice);
      mockTypeOrmRepository.save.mockResolvedValue(mockDevice);

      const result = await deviceRepository.create(createDeviceDto);

      expect(mockTypeOrmRepository.create).toHaveBeenCalledWith({
        deviceName: createDeviceDto.deviceName,
        username: createDeviceDto.username,
      });
      expect(bcrypt.hash).toHaveBeenCalledWith('test-password', 12);
      expect(mockDevice.passwordHash).toBe('hashed-password');
      expect(mockDevice.password).toBeUndefined();
      expect(mockTypeOrmRepository.save).toHaveBeenCalledWith(mockDevice);
      expect(result).toEqual(mockDevice);
    });
  });

  describe('findAll', () => {
    it('should return paginated devices', async () => {
      const mockDevices = [
        { id: 1, deviceName: 'device1' } as Device,
        { id: 2, deviceName: 'device2' } as Device,
      ];
      const totalCount = 10;

      mockTypeOrmRepository.findAndCount.mockResolvedValue([mockDevices, totalCount]);

      const result = await deviceRepository.findAll(0, 5);

      expect(mockTypeOrmRepository.findAndCount).toHaveBeenCalledWith({
        skip: 0,
        take: 5,
        order: { createdAt: 'DESC' },
      });
      expect(result).toEqual([mockDevices, totalCount]);
    });

    it('should use default pagination values', async () => {
      mockTypeOrmRepository.findAndCount.mockResolvedValue([[], 0]);

      await deviceRepository.findAll();

      expect(mockTypeOrmRepository.findAndCount).toHaveBeenCalledWith({
        skip: 0,
        take: 10,
        order: { createdAt: 'DESC' },
      });
    });
  });

  describe('findById', () => {
    it('should return device when found', async () => {
      const mockDevice = { id: 1, deviceName: 'test-device' } as Device;
      mockTypeOrmRepository.findOne.mockResolvedValue(mockDevice);

      const result = await deviceRepository.findById(1);

      expect(mockTypeOrmRepository.findOne).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(result).toEqual(mockDevice);
    });

    it('should return null when device not found', async () => {
      mockTypeOrmRepository.findOne.mockResolvedValue(null);

      const result = await deviceRepository.findById(999);

      expect(result).toBeNull();
    });
  });

  describe('findByUsername', () => {
    it('should return device when found by username', async () => {
      const mockDevice = { id: 1, username: 'test-user' } as Device;
      mockTypeOrmRepository.findOne.mockResolvedValue(mockDevice);

      const result = await deviceRepository.findByUsername('test-user');

      expect(mockTypeOrmRepository.findOne).toHaveBeenCalledWith({ where: { username: 'test-user' } });
      expect(result).toEqual(mockDevice);
    });

    it('should return null when username not found', async () => {
      mockTypeOrmRepository.findOne.mockResolvedValue(null);

      const result = await deviceRepository.findByUsername('nonexistent');

      expect(result).toBeNull();
    });
  });

  describe('findByDeviceName', () => {
    it('should return device when found by device name', async () => {
      const mockDevice = { id: 1, deviceName: 'test-device' } as Device;
      mockTypeOrmRepository.findOne.mockResolvedValue(mockDevice);

      const result = await deviceRepository.findByDeviceName('test-device');

      expect(mockTypeOrmRepository.findOne).toHaveBeenCalledWith({ where: { deviceName: 'test-device' } });
      expect(result).toEqual(mockDevice);
    });
  });

  describe('update', () => {
    it('should update device when found', async () => {
      const updateDto: UpdateDeviceDto = { isActive: false };
      const existingDevice = {
        id: 1,
        deviceName: 'test-device',
        isActive: true,
      } as Device;
      const updatedDevice = { ...existingDevice, ...updateDto } as Device;

      mockTypeOrmRepository.findOne.mockResolvedValue(existingDevice);
      mockTypeOrmRepository.save.mockResolvedValue(updatedDevice);

      const result = await deviceRepository.update(1, updateDto);

      expect(mockTypeOrmRepository.findOne).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(mockTypeOrmRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ ...existingDevice, ...updateDto })
      );
      expect(bcrypt.hash).not.toHaveBeenCalled();
      expect(result).toEqual(updatedDevice);
    });

    it('should hash password when password is provided', async () => {
      const updateDto: UpdateDeviceDto = { password: 'new-password' } as UpdateDeviceDto;
      const existingDevice = {
        id: 1,
        deviceName: 'test-device',
        passwordHash: 'old-hash',
      } as Device;
      const updatedDevice = { ...existingDevice, passwordHash: 'hashed-password' } as Device;

      mockTypeOrmRepository.findOne.mockResolvedValue(existingDevice);
      mockTypeOrmRepository.save.mockResolvedValue(updatedDevice);

      await deviceRepository.update(1, updateDto);

      expect(bcrypt.hash).toHaveBeenCalledWith('new-password', 12);
      expect(mockTypeOrmRepository.save.mock.calls[0][0].password).toBeUndefined();
      expect(mockTypeOrmRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ passwordHash: 'hashed-password' })
      );
    });

    it('should return null when device not found', async () => {
      mockTypeOrmRepository.findOne.mockResolvedValue(null);

      const result = await deviceRepository.update(999, { isActive: false });

      expect(result).toBeNull();
      expect(mockTypeOrmRepository.save).not.toHaveBeenCalled();
    });
  });

  describe('remove', () => {
    it('should return true when device is successfully removed', async () => {
      const deleteResult: UpdateResult = { affected: 1, raw: {}, generatedMaps: [] };
      mockTypeOrmRepository.softDelete.mockResolvedValue(deleteResult as any);

      const result = await deviceRepository.remove(1);

      expect(mockTypeOrmRepository.softDelete).toHaveBeenCalledWith(1);
      expect(result).toBe(true);
    });

    it('should return false when device not found', async () => {
      const deleteResult: UpdateResult = { affected: 0, raw: {}, generatedMaps: [] };
      mockTypeOrmRepository.softDelete.mockResolvedValue(deleteResult as any);

      const result = await deviceRepository.remove(999);

      expect(result).toBe(false);
    });

    it('should return false when affected count is undefined', async () => {
      const deleteResult: UpdateResult = { affected: undefined, raw: {}, generatedMaps: [] };
      mockTypeOrmRepository.softDelete.mockResolvedValue(deleteResult as any);

      const result = await deviceRepository.remove(1);

      expect(result).toBe(false);
    });
  });

  describe('resetPassword', () => {
    it('should reset password when device exists', async () => {
      const existingDevice = {
        id: 1,
        deviceName: 'test-device',
      } as Device;
      const updatedDevice = { ...existingDevice, passwordHash: 'hashed-password' } as Device;

      mockTypeOrmRepository.findOne.mockResolvedValue(existingDevice);
      mockTypeOrmRepository.save.mockResolvedValue(updatedDevice);

      const result = await deviceRepository.resetPassword(1, 'new-password');

      expect(mockTypeOrmRepository.findOne).toHaveBeenCalledWith({ where: { id: 1 } });
      expect(bcrypt.hash).toHaveBeenCalledWith('new-password', 12);
      expect(mockTypeOrmRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({ passwordHash: 'hashed-password' })
      );
      expect(result).toBe(true);
    });

    it('should return false when device not found', async () => {
      mockTypeOrmRepository.findOne.mockResolvedValue(null);

      const result = await deviceRepository.resetPassword(999, 'new-password');

      expect(result).toBe(false);
      expect(mockTypeOrmRepository.save).not.toHaveBeenCalled();
    });
  });
});