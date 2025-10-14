import type { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';

export const databaseConfig = (
  configService: ConfigService,
): TypeOrmModuleOptions => ({
  type: 'postgres',
  host: configService.get<string>('databaseHost'),
  port: configService.get<number>('databasePort'),
  username: configService.get<string>('databaseUsername'),
  password: configService.get<string>('databasePassword'),
  database: configService.get<string>('databaseName'),
  entities: [__dirname + '/../**/*.entity{.ts,.js}'],
  autoLoadEntities: true,
  migrations: ['dist/database/migrations/**/*{.ts,.js}'],
  synchronize: configService.get<string>('nodeEnv') === 'development',
  logging: configService.get<string>('nodeEnv') === 'development',
  retryAttempts: 3,
  retryDelay: 3000,
});