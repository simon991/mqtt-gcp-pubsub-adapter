import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DeviceModule } from './device.module';
import { DeviceService } from './services/device.service';
import { DeviceRepository } from './repositories/device.repository';
import { Device } from './entities/device.entity';
import { DeviceActivity } from './entities/device-activity.entity';

describe('DeviceModule Integration', () => {
  let module: TestingModule;
  let deviceService: DeviceService;
  let mockDeviceRepo: jest.Mocked<Repository<Device>>;
  let mockDeviceActivityRepo: jest.Mocked<Repository<DeviceActivity>>;

  beforeAll(async () => {
    // Create comprehensive mocks for the repositories
    mockDeviceRepo = {
      create: jest.fn(),
      save: jest.fn(),
      findAndCount: jest.fn(),
      findOne: jest.fn(),
      softDelete: jest.fn(),
      // Add other methods as needed
      manager: {} as any,
      metadata: {} as any,
      target: Device,
      queryRunner: undefined,
    } as any;

    mockDeviceActivityRepo = {
      create: jest.fn(),
      save: jest.fn(),
      find: jest.fn(),
      // Add other methods as needed
      manager: {} as any,
      metadata: {} as any,
      target: DeviceActivity,
      queryRunner: undefined,
    } as any;

    module = await Test.createTestingModule({
      imports: [DeviceModule],
    })
      .overrideProvider(getRepositoryToken(Device))
      .useValue(mockDeviceRepo)
      .overrideProvider(getRepositoryToken(DeviceActivity))
      .useValue(mockDeviceActivityRepo)
      .compile();

    deviceService = module.get<DeviceService>(DeviceService);
  });

  afterAll(async () => {
    await module?.close();
  });

  it('should be defined', () => {
    expect(deviceService).toBeDefined();
  });

  it('should create, find, update, and remove a device through the full service layer', async () => {
    const createDto = {
      deviceName: 'integration-test-device',
      username: 'integration-user',
      password: 'test-password-123',
    };

    // Mock the complete device creation flow
    const mockCreatedDevice = {
      id: 1,
      deviceName: createDto.deviceName,
      username: createDto.username,
      passwordHash: 'hashed-password',
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      validatePassword: jest.fn(),
    } as any;

    // Setup mocks for device creation (checking uniqueness)
    mockDeviceRepo.findOne
      .mockResolvedValueOnce(null) // findByDeviceName returns null (no conflict)
      .mockResolvedValueOnce(null) // findByUsername returns null (no conflict)
      .mockResolvedValue(mockCreatedDevice); // subsequent findById calls

    mockDeviceRepo.create.mockReturnValue(mockCreatedDevice);
    mockDeviceRepo.save.mockResolvedValue(mockCreatedDevice);

    // Test device creation
    const createdDevice = await deviceService.create(createDto);
    expect(createdDevice).toBeDefined();
    expect(createdDevice.deviceName).toBe(createDto.deviceName);
    expect(createdDevice.username).toBe(createDto.username);
    expect(mockDeviceRepo.create).toHaveBeenCalledWith(createDto);

    // Test finding device by ID
    const foundDevice = await deviceService.findById(1);
    expect(foundDevice).toBe(mockCreatedDevice);
    expect(mockDeviceRepo.findOne).toHaveBeenCalledWith({ where: { id: 1 } });

    // Test finding device by username
    const foundByUsername = await deviceService.findByUsername(createDto.username);
    expect(foundByUsername).toEqual(expect.objectContaining({ id: mockCreatedDevice.id }));

    // Test credential validation
    mockCreatedDevice.validatePassword.mockResolvedValue(true);
    const validCredentials = await deviceService.validateCredentials(
      createDto.username,
      createDto.password,
    );
    expect(validCredentials).toEqual(expect.objectContaining({ id: mockCreatedDevice.id }));
    expect(mockCreatedDevice.validatePassword).toHaveBeenCalledWith(createDto.password);

    // Test invalid credentials
    mockCreatedDevice.validatePassword.mockResolvedValue(false);
    const invalidCredentials = await deviceService.validateCredentials(
      createDto.username,
      'wrong-password',
    );
    expect(invalidCredentials).toBeNull();

    // Test device update
    const updateDto = { isActive: false };
    const updatedDevice = { ...mockCreatedDevice, isActive: false };
    mockDeviceRepo.save.mockResolvedValue(updatedDevice as any);
    
    const updateResult = await deviceService.update(1, updateDto);
    expect(updateResult.isActive).toBe(false);

    // Test password reset
    mockDeviceRepo.save.mockResolvedValue(mockCreatedDevice);
    await deviceService.resetPassword(1, { newPassword: 'new-password-456' });
    expect(mockDeviceRepo.save).toHaveBeenCalled();

    // Test device removal
    mockDeviceRepo.softDelete.mockResolvedValue({ affected: 1, raw: {}, generatedMaps: [] });
    await deviceService.remove(1);
    expect(mockDeviceRepo.softDelete).toHaveBeenCalledWith(1);
  });

  it('should handle device service error cases', async () => {
    // Test conflict when device name exists
    const existingDevice = { id: 2, deviceName: 'existing-device' } as Device;
    mockDeviceRepo.findOne.mockResolvedValue(existingDevice);

    const createDto = {
      deviceName: 'existing-device',
      username: 'new-user',
      password: 'password',
    };

    await expect(deviceService.create(createDto)).rejects.toThrow('Device name already exists');

    // Test not found error
    mockDeviceRepo.findOne.mockResolvedValue(null);
    await expect(deviceService.findById(999)).rejects.toThrow('not found');
  });
});