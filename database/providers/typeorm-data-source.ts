import 'dotenv/config';
import { DataSource, DataSourceOptions } from 'typeorm';
import { Device } from '../../src/modules/device/entities/device.entity';
import { DeviceActivity } from '../../src/modules/device/entities/device-activity.entity';

const defaultOptions = {
  type: 'postgres',
  host: process.env.DATABASE_HOST ?? 'localhost',
  port: Number(process.env.DATABASE_PORT ?? 5432),
  username: process.env.DATABASE_USERNAME ?? 'postgres',
  password: process.env.DATABASE_PASSWORD ?? 'postgres',
  database: process.env.DATABASE_NAME ?? 'cloudlink_mqtt_gateway',
  entities: [Device, DeviceActivity],
  migrations: ['database/migrations/*{.ts,.js}'],
  migrationsRun: false,
  synchronize: false,
  logging: process.env.NODE_ENV === 'development',
} as DataSourceOptions;

export const createDataSource = (overrides: Partial<DataSourceOptions> = {}): DataSource => {
  const mergedOptions = { ...defaultOptions, ...overrides } as DataSourceOptions;
  return new DataSource(mergedOptions);
};

export const appDataSource = createDataSource();
