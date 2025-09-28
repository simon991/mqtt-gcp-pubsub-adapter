import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { Device } from '@/modules/device/entities/device.entity';
import { DeviceService } from '@/modules/device/services/device.service';
import { PubsubClientService } from '@/modules/pubsub/services/pubsub-client.service';
import { AppConfig } from '@/config/configuration';
import { MqttMessageTransformerService, TransformMessageInput } from './mqtt-message-transformer.service';
import { ModuleRef } from '@nestjs/core';

const DEFAULT_TIMESTAMP = (): Date => new Date();

export interface ForwardMessageContext {
  username?: string | null;
  clientId?: string | null;
  topic: string;
  payload: Buffer | string;
  qos?: number;
  retain?: boolean;
  packetId?: number;
  timestamp?: Date;
  device?: Device | null;
}

interface ForwardingTask {
  context: ForwardMessageContext;
  deduplicationId: string;
  attempt: number;
}

interface DedupEntry {
  expiresAt: number;
}

export interface ForwarderMetrics {
  received: number;
  forwarded: number;
  duplicates: number;
  dropped: number;
  failed: number;
  retried: number;
  queueDepth: number;
  inFlight: number;
  lastError?: string;
}

@Injectable()
export class MqttMessageForwarderService implements OnModuleDestroy {
  private readonly logger = new Logger(MqttMessageForwarderService.name);
  private readonly pending: ForwardingTask[] = [];
  private readonly dedupCache = new Map<string, DedupEntry>();
  private readonly retryTimers = new Set<NodeJS.Timeout>();

  private readonly maxConcurrency: number;
  private readonly queueCapacity: number;
  private readonly dedupTtlMs: number;
  private readonly maxAttempts: number;
  private readonly retryBackoffMs: number;

  private activeCount = 0;
  private metrics: ForwarderMetrics = {
    received: 0,
    forwarded: 0,
    duplicates: 0,
    dropped: 0,
    failed: 0,
    retried: 0,
    queueDepth: 0,
    inFlight: 0,
  };
  private pubsubClientRef?: PubsubClientService;
  private deviceServiceRef?: DeviceService;

  constructor(
    private readonly transformer: MqttMessageTransformerService,
    private readonly configService: ConfigService<AppConfig>,
    private readonly moduleRef: ModuleRef,
  ) {
    const maxConcurrency = this.configService.get('mqttForwarderMaxConcurrency', { infer: true }) ?? 4;
    const queueCapacity = this.configService.get('mqttForwarderQueueCapacity', { infer: true }) ?? 500;
    const dedupTtlMs = this.configService.get('mqttForwarderDedupTtlMs', { infer: true }) ?? 60000;
    const maxAttempts = this.configService.get('mqttForwarderMaxAttempts', { infer: true }) ?? 4;
    const retryBackoffMs = this.configService.get('mqttForwarderRetryBackoffMs', { infer: true }) ?? 100;

    this.maxConcurrency = Math.max(1, maxConcurrency);
    this.queueCapacity = Math.max(this.maxConcurrency, queueCapacity);
    this.dedupTtlMs = Math.max(0, dedupTtlMs);
    this.maxAttempts = Math.max(1, maxAttempts);
    this.retryBackoffMs = Math.max(0, retryBackoffMs);
  }

  async onModuleDestroy(): Promise<void> {
    for (const timer of this.retryTimers) {
      clearTimeout(timer);
    }
    this.retryTimers.clear();
    this.pending.splice(0);
    this.dedupCache.clear();
  }

  getMetrics(): ForwarderMetrics {
    return {
      ...this.metrics,
      queueDepth: this.pending.length,
      inFlight: this.activeCount,
    };
  }

  forwardMessage(context: ForwardMessageContext): void {
    this.metrics.received += 1;

    const username = context.username ?? undefined;
    if (!username) {
      this.metrics.failed += 1;
      this.metrics.lastError = 'Missing username for published message';
      this.logger.warn(
        `Skipping MQTT message on topic ${context.topic} because username was not provided`,
      );
      return;
    }

    const timestamp = context.timestamp ?? DEFAULT_TIMESTAMP();
    const deduplicationId = this.createDeduplicationId(context, username);

    this.pruneDedupCache();

    if (this.isDuplicate(deduplicationId)) {
      this.metrics.duplicates += 1;
      return;
    }

    if (this.isQueueFull()) {
      this.metrics.dropped += 1;
      this.metrics.lastError = 'Forwarding queue capacity reached';
      this.logger.error(
        `Dropping MQTT message for ${context.topic} due to queue capacity (${this.queueCapacity})`,
      );
      return;
    }

    if (this.dedupTtlMs !== 0) {
      this.dedupCache.set(deduplicationId, {
        expiresAt: Date.now() + this.dedupTtlMs,
      });
    }

    const task: ForwardingTask = {
      context: {
        ...context,
        username,
        timestamp,
      },
      deduplicationId,
      attempt: 1,
    };

    this.enqueueTask(task);
  }

  private enqueueTask(task: ForwardingTask): void {
    this.pending.push(task);
    this.metrics.queueDepth = this.pending.length;
    this.processQueue();
  }

  private processQueue(): void {
    while (this.activeCount < this.maxConcurrency && this.pending.length > 0) {
      const task = this.pending.shift()!;
      this.activeCount += 1;
      this.metrics.inFlight = this.activeCount;

      this.executeTask(task)
        .catch((error) => {
          this.logger.warn(
            `Forwarding task failed for topic ${task.context.topic} (attempt ${task.attempt})`,
            error instanceof Error ? error.stack : String(error),
          );
        })
        .finally(() => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          this.metrics.inFlight = this.activeCount;
          this.metrics.queueDepth = this.pending.length;
          this.processQueue();
        });
    }
  }

  private async executeTask(task: ForwardingTask): Promise<void> {
    try {
      const device = await this.resolveDevice(task.context);

      const transformInput: TransformMessageInput = {
        topic: task.context.topic,
        payload: task.context.payload,
        username: task.context.username!,
        clientId: task.context.clientId,
        device,
        qos: task.context.qos,
        retain: task.context.retain,
        packetId: task.context.packetId,
        timestamp: task.context.timestamp ?? DEFAULT_TIMESTAMP(),
        deduplicationId: task.deduplicationId,
      };

      const { request } = this.transformer.transform(transformInput);
  await this.getPubsubClient().publish(request);

      this.metrics.forwarded += 1;
    } catch (error) {
      const err = error as Error;
      this.metrics.lastError = err.message;

      if (task.attempt < this.maxAttempts) {
        this.metrics.retried += 1;
        this.scheduleRetry(task);
      } else {
        this.metrics.failed += 1;
        this.logger.error(
          `Dropping MQTT message for topic ${task.context.topic} after ${task.attempt} attempts`,
          err,
        );
      }
    }
  }

  private scheduleRetry(task: ForwardingTask): void {
    const delay = this.retryBackoffMs * Math.pow(2, task.attempt - 1);
    const nextTask: ForwardingTask = {
      context: task.context,
      deduplicationId: task.deduplicationId,
      attempt: task.attempt + 1,
    };

    const timer = setTimeout(() => {
      this.retryTimers.delete(timer);
      this.enqueueTask(nextTask);
    }, delay);

    this.retryTimers.add(timer);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  private getPubsubClient(): PubsubClientService {
    if (!this.pubsubClientRef) {
      this.pubsubClientRef = this.moduleRef.get(PubsubClientService, { strict: false });
      if (!this.pubsubClientRef) {
        throw new Error('Pub/Sub client service is not available');
      }
    }

    return this.pubsubClientRef;
  }

  private getDeviceService(): DeviceService {
    if (!this.deviceServiceRef) {
      this.deviceServiceRef = this.moduleRef.get(DeviceService, { strict: false });
      if (!this.deviceServiceRef) {
        throw new Error('Device service is not available');
      }
    }

    return this.deviceServiceRef;
  }

  private async resolveDevice(context: ForwardMessageContext): Promise<Device | null> {
    if (context.device !== undefined) {
      return context.device;
    }

    if (!context.username) {
      context.device = null;
      return null;
    }

  const device = await this.getDeviceService().findByUsername(context.username);
    context.device = device;
    return device;
  }

  private pruneDedupCache(): void {
    if (this.dedupTtlMs === 0) {
      return;
    }

    const now = Date.now();
    for (const [key, entry] of this.dedupCache.entries()) {
      if (entry.expiresAt <= now) {
        this.dedupCache.delete(key);
      }
    }
  }

  private isDuplicate(deduplicationId: string): boolean {
    if (this.dedupTtlMs === 0) {
      return false;
    }

    const entry = this.dedupCache.get(deduplicationId);
    if (!entry) {
      return false;
    }

    if (entry.expiresAt === Number.POSITIVE_INFINITY) {
      return true;
    }

    if (entry.expiresAt <= Date.now()) {
      this.dedupCache.delete(deduplicationId);
      return false;
    }

    return true;
  }

  private isQueueFull(): boolean {
    return this.pending.length + this.activeCount >= this.queueCapacity;
  }

  private createDeduplicationId(context: ForwardMessageContext, username: string): string {
    const hash = createHash('sha256');
    hash.update(username);
    hash.update('|');
    hash.update(context.topic);
    hash.update('|');

    if (Buffer.isBuffer(context.payload)) {
      hash.update(context.payload);
    } else {
      hash.update(Buffer.from(context.payload, 'utf8'));
    }

    if (context.qos !== undefined) {
      hash.update(`|qos:${context.qos}`);
    }

    if (context.retain) {
      hash.update('|retain');
    }

    if (context.clientId) {
      hash.update(`|client:${context.clientId}`);
    }

    if (context.packetId !== undefined) {
      hash.update(`|packet:${context.packetId}`);
    }

    return hash.digest('hex');
  }
}
