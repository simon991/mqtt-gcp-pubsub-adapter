import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthModule } from './modules/health/health.module';
import { DeviceModule } from './modules/device/device.module';
import { MqttModule } from './modules/mqtt/mqtt.module';
import { PubsubModule } from './modules/pubsub/pubsub.module';
import { databaseConfig } from './config/database.config';
import { configuration, validationSchema } from './config/configuration';

@Module({
  imports: [
    // Configuration module with validation
    ConfigModule.forRoot({
      isGlobal: true,
      load: [configuration],
      validationSchema,
      validationOptions: {
        allowUnknown: true,
        abortEarly: false,
      },
    }),
    
    // Database module
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: databaseConfig,
      inject: [ConfigService],
    }),

    // Feature modules
    HealthModule,
    DeviceModule,
    MqttModule,
    PubsubModule,
  ],
})
export class AppModule {}