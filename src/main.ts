import { NestFactory } from '@nestjs/core';
import { INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppModule } from './app.module';
import { Logger } from '@nestjs/common';
import { ConnectionRegistryService } from '@/modules/mqtt/services/connection-registry.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);
  const logger = new Logger('Bootstrap');
  const connectionRegistry = app.get(ConnectionRegistryService);

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // Enable CORS for development
  app.enableCors({
    origin: process.env.NODE_ENV === 'production' ? false : true,
    credentials: true,
  });

  // Global prefix for API routes
  app.setGlobalPrefix('api/v1');

  const port = configService.get<number>('API_PORT', 3000);

  registerSigtermHandler(app, connectionRegistry, logger);

  await app.listen(port);

  logger.log(`🚀 Application is running on: http://localhost:${port}/api/v1`);
  logger.log(`📊 Environment: ${configService.get('NODE_ENV', 'development')}`);
}

bootstrap().catch((error) => {
  console.error('❌ Error starting application:', error);
  process.exit(1);
});

function registerSigtermHandler(
  app: INestApplication,
  connectionRegistry: ConnectionRegistryService,
  logger: Logger,
): void {
  let shuttingDown = false;

  const handleSigterm = async () => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;
    logger.warn('SIGTERM received. Flushing connection registry before shutdown...');

    try {
      await connectionRegistry.cleanupLocalConnections();
      logger.log('Redis connection registry cleaned successfully');
    } catch (error) {
      logger.error('Failed to clean Redis connection registry', (error as Error).stack);
    }

    try {
      await app.close();
    } catch (error) {
      logger.error('Error while closing Nest application during SIGTERM handling', (error as Error).stack);
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGTERM', () => {
    void handleSigterm();
  });
}