import { Test, TestingModule } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { PGliteDriver } from 'typeorm-pglite';
import { DeviceModule } from './device.module';
import { DeviceService } from './services/device.service';
import { DeviceActivityService } from './services/device-activity.service';
import { Device } from './entities/device.entity';
import { DeviceActivity, DeviceEventType } from './entities/device-activity.entity';
import { DeviceSchema1758989462901 } from '../../../database/migrations/1758989462901-DeviceSchema';

jest.setTimeout(20000);

describe('DeviceModule Integration (database)', () => {
  let dataSource: DataSource;
  let moduleRef: TestingModule;
  let deviceService: DeviceService;
  let activityService: DeviceActivityService;
  let deviceRepository: Repository<Device>;
  let activityRepository: Repository<DeviceActivity>;

  beforeAll(async () => {
    const pgliteDriver = new PGliteDriver({
      dataDir: 'memory://device-module-tests',
      database: 'device_integration',
      username: 'postgres',
    });

    const dataSourceOptions = {
      type: 'postgres' as const,
      driver: pgliteDriver.driver,
      entities: [Device, DeviceActivity],
      migrations: [DeviceSchema1758989462901],
      logging: false,
      synchronize: false,
      migrationsRun: false,
    };

    dataSource = new DataSource(dataSourceOptions as any);
    await dataSource.initialize();
    await dataSource.runMigrations();

    moduleRef = await Test.createTestingModule({
      imports: [
        TypeOrmModule.forRootAsync({
          useFactory: async () => dataSourceOptions,
          dataSourceFactory: async () => dataSource,
        }),
        DeviceModule,
      ],
    }).compile();

    deviceService = moduleRef.get(DeviceService);
    activityService = moduleRef.get(DeviceActivityService);
    deviceRepository = moduleRef.get<Repository<Device>>(getRepositoryToken(Device));
    activityRepository = moduleRef.get<Repository<DeviceActivity>>(getRepositoryToken(DeviceActivity));
  });

  afterEach(async () => {
    if (activityRepository) {
      await activityRepository.query('TRUNCATE TABLE device_activity RESTART IDENTITY CASCADE;');
    }
    if (deviceRepository) {
      await deviceRepository.query('TRUNCATE TABLE devices RESTART IDENTITY CASCADE;');
    }
  });

  afterAll(async () => {
    if (moduleRef) {
      await moduleRef.close();
    }
    if (dataSource?.isInitialized) {
      await dataSource.destroy();
    }
  });

  it('runs migrations and persists device lifecycle activity', async () => {
    expect(await dataSource.showMigrations()).toBe(false);

    const device = await deviceService.create({
      deviceName: 'integration-device',
      username: 'integration-user',
      password: 's3cret-pass',
    });

    expect(device.id).toBeDefined();

    const storedDevice = await deviceRepository.findOne({ where: { id: device.id } });
    expect(storedDevice).not.toBeNull();
    expect(storedDevice?.passwordHash).toBeDefined();
    expect(storedDevice?.passwordHash).not.toEqual('s3cret-pass');

    const isValid = await storedDevice!.validatePassword('s3cret-pass');
    expect(isValid).toBe(true);

    await activityService.recordConnection(device, '127.0.0.1');
    await activityService.recordPublish(device, 'telemetry/integration-device', '{"temp":72}');
    await activityService.recordDisconnection(device, '127.0.0.1', 'test complete');

    const activityTimeline = await activityRepository.find({
      where: { deviceId: device.id },
      order: { timestamp: 'ASC' },
    });

    expect(activityTimeline).toHaveLength(3);
    expect(activityTimeline.map((activity) => activity.eventType)).toEqual([
      DeviceEventType.CONNECT,
      DeviceEventType.PUBLISH,
      DeviceEventType.DISCONNECT,
    ]);

    expect(activityTimeline[1].topic).toBe('telemetry/integration-device');
    expect(activityTimeline[1].payload).toBe('{"temp":72}');
    expect(activityTimeline[0].remoteAddr).toBe('127.0.0.1');

    const recent = await activityService.getRecentActivity(device.id, 5);
    expect(recent.length).toBe(3);
  });

  it('records authentication failures without a device reference', async () => {
    await activityService.recordAuthFailure('unknown-user', '10.0.0.2', 'invalid credentials');

    const failures = await activityRepository.find({ order: { timestamp: 'DESC' } });

    expect(failures).toHaveLength(1);
    expect(failures[0].deviceId).toBeNull();
    expect(failures[0].topic).toBe('unknown-user');
    expect(failures[0].eventType).toBe(DeviceEventType.AUTH_FAILED);
    expect(failures[0].payload).toBe('invalid credentials');
  });
});