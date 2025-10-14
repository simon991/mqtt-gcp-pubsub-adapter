import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '@/config/configuration';
import Redis, { Redis as RedisClient } from 'ioredis';

@Injectable()
export class ConnectionRegistryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ConnectionRegistryService.name);
  private readonly redis: RedisClient;
  private readonly instanceIp: string;
  private readonly localClients = new Set<string>();

  constructor(private readonly configService: ConfigService<AppConfig>) {
    const host = this.configService.get('redisHost', { infer: true }) ?? 'localhost';
    const port = this.configService.get('redisPort', { infer: true }) ?? 6379;
    this.instanceIp = this.configService.get('instanceIp', { infer: true }) ?? '127.0.0.1';

    this.redis = new Redis({
      host,
      port,
      lazyConnect: true,
      maxRetriesPerRequest: null,
    });

    this.redis.on('error', (error: Error) => {
      this.logger.error(`Redis connection error: ${error.message}`, error.stack);
    });

    this.redis.on('reconnecting', () => {
      this.logger.warn('Redis connection lost, attempting to reconnect...');
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      if (this.redis.status === 'end') {
        return;
      }

      await this.redis.connect();
      this.logger.log('Connected to Redis connection registry');
    } catch (error) {
      this.logger.error('Failed to establish Redis connection registry client', (error as Error).stack);
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.cleanupLocalConnections();

    try {
      await this.redis.quit();
    } catch (error) {
      this.logger.warn(`Error while closing Redis connection: ${(error as Error).message}`, (error as Error).stack);
    }
  }

  getLocalInstanceIp(): string {
    return this.instanceIp;
  }

  isLocalInstance(ip: string | null | undefined): boolean {
    return Boolean(ip) && ip === this.instanceIp;
  }

  async registerClient(clientId: string | undefined | null): Promise<void> {
    if (!clientId) {
      return;
    }

    const key = this.buildKey(clientId);

    try {
      await this.redis.set(key, this.instanceIp);
      this.localClients.add(clientId);
      this.logger.debug(`Registered client ${clientId} to instance ${this.instanceIp}`);
    } catch (error) {
      this.logger.error(`Failed to register client ${clientId} in Redis`, (error as Error).stack);
      throw error;
    }
  }

  async removeClient(clientId: string | undefined | null): Promise<void> {
    if (!clientId) {
      return;
    }

    const key = this.buildKey(clientId);

    try {
      await this.redis.del(key);
    } catch (error) {
      this.logger.warn(`Failed to remove client ${clientId} from Redis`, (error as Error).stack);
    } finally {
      this.localClients.delete(clientId);
    }
  }

  async resolveInstance(clientId: string | undefined | null): Promise<string | null> {
    if (!clientId) {
      return null;
    }

    try {
      const key = this.buildKey(clientId);
      const value = await this.redis.get(key);
      return value ?? null;
    } catch (error) {
      this.logger.error(`Failed to resolve instance for client ${clientId}`, (error as Error).stack);
      throw error;
    }
  }

  async cleanupLocalConnections(): Promise<void> {
    if (this.localClients.size === 0) {
      return;
    }

    this.logger.log(`Cleaning up ${this.localClients.size} Redis connection registry entries for graceful shutdown`);

    const clients = Array.from(this.localClients);
    for (const clientId of clients) {
      await this.removeClient(clientId);
    }
  }

  async ping(): Promise<string> {
    return this.redis.ping();
  }

  private buildKey(clientId: string): string {
    return `device:${clientId}`;
  }
}
