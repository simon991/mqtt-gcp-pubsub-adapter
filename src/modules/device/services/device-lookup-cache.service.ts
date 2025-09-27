import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Device } from '../entities/device.entity';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const DEFAULT_CACHE_TTL_MS = 5000;

@Injectable()
export class DeviceLookupCacheService {
  private readonly logger = new Logger(DeviceLookupCacheService.name);
  private readonly ttlMs: number;
  private readonly usernameCache = new Map<string, CacheEntry<Device | null>>();
  private readonly deviceNameCache = new Map<string, CacheEntry<Device | null>>();

  constructor(@Optional() private readonly configService?: ConfigService) {
  const configuredTtl = this.configService?.get<number>('deviceCacheTtlMs', DEFAULT_CACHE_TTL_MS);
  const ttlCandidate = configuredTtl ?? DEFAULT_CACHE_TTL_MS;
  this.ttlMs = Number.isFinite(ttlCandidate) && ttlCandidate >= 0 ? ttlCandidate : DEFAULT_CACHE_TTL_MS;

    if (this.ttlMs === 0) {
      this.logger.warn('Device lookup cache TTL set to 0ms. Caching is effectively disabled.');
    }
  }

  getByUsername(username: string): Device | null | undefined {
    return this.getFromCache(this.usernameCache, username);
  }

  getByDeviceName(deviceName: string): Device | null | undefined {
    return this.getFromCache(this.deviceNameCache, deviceName);
  }

  cacheDevice(device: Device): void {
    if (this.ttlMs === 0) {
      return;
    }

    const sanitized = this.cloneDevice(device);
    const expiresAt = Date.now() + this.ttlMs;

    this.usernameCache.set(device.username, { value: sanitized, expiresAt });
    this.deviceNameCache.set(device.deviceName, { value: sanitized, expiresAt });
  }

  cacheNullForUsername(username: string): void {
    if (this.ttlMs === 0) {
      return;
    }

    this.usernameCache.set(username, { value: null, expiresAt: Date.now() + this.ttlMs });
  }

  cacheNullForDeviceName(deviceName: string): void {
    if (this.ttlMs === 0) {
      return;
    }

    this.deviceNameCache.set(deviceName, { value: null, expiresAt: Date.now() + this.ttlMs });
  }

  invalidateByUsername(username: string): void {
    this.usernameCache.delete(username);
  }

  invalidateByDeviceName(deviceName: string): void {
    this.deviceNameCache.delete(deviceName);
  }

  invalidateDevice(device: Device | null | undefined): void {
    if (!device) {
      return;
    }

    this.invalidateByUsername(device.username);
    this.invalidateByDeviceName(device.deviceName);
  }

  clear(): void {
    this.usernameCache.clear();
    this.deviceNameCache.clear();
  }

  private getFromCache(
    store: Map<string, CacheEntry<Device | null>>,
    key: string,
  ): Device | null | undefined {
    const entry = store.get(key);
    if (!entry) {
      return undefined;
    }

    if (entry.expiresAt <= Date.now()) {
      store.delete(key);
      return undefined;
    }

    return entry.value ? this.cloneDevice(entry.value) : null;
  }

  private cloneDevice(device: Device): Device {
    return Object.assign(Object.create(Object.getPrototypeOf(device)), device);
  }
}
