import { ConfigService } from '@nestjs/config';
import { MqttMessageForwarderService, ForwardMessageContext } from './mqtt-message-forwarder.service';
import { MqttMessageTransformerService } from './mqtt-message-transformer.service';
import { PubsubClientService } from '@/modules/pubsub/services/pubsub-client.service';
import { DeviceService } from '@/modules/device/services/device.service';
import { AppConfig } from '@/config/configuration';
import { ModuleRef } from '@nestjs/core';

const flushQueue = async () => {
  await new Promise((resolve) => setImmediate(resolve));
};

const sleep = async (ms: number) => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

describe('MqttMessageForwarderService', () => {
  let transformer: { transform: jest.Mock };
  let pubsubClient: { publish: jest.Mock };
  let deviceService: { findByUsername: jest.Mock };
  let configService: ConfigService<AppConfig>;
  let moduleRef: { get: jest.Mock };
  let service: MqttMessageForwarderService;

  const createService = (overrides: Partial<Record<string, number>> = {}) => {
    const defaults: Record<string, number> = {
      mqttForwarderMaxConcurrency: 2,
      mqttForwarderQueueCapacity: 5,
      mqttForwarderDedupTtlMs: 60000,
      mqttForwarderMaxAttempts: 3,
      mqttForwarderRetryBackoffMs: 10,
    };

    configService = {
      get: jest.fn((key: string) => {
        if (key in overrides) {
          return overrides[key];
        }
        return defaults[key] ?? undefined;
      }),
    } as unknown as ConfigService<AppConfig>;

    moduleRef = {
      get: jest.fn((token: unknown) => {
        if (token === PubsubClientService) {
          return pubsubClient as unknown as PubsubClientService;
        }

        if (token === DeviceService) {
          return deviceService as unknown as DeviceService;
        }

        return undefined;
      }),
    } as unknown as { get: jest.Mock };

    service = new MqttMessageForwarderService(
      transformer as unknown as MqttMessageTransformerService,
      configService,
      moduleRef as unknown as ModuleRef,
    );
  };

  const buildContext = (context: Partial<ForwardMessageContext> = {}): ForwardMessageContext => ({
    username: 'device-1',
    clientId: 'device-1',
    topic: 'event',
    payload: Buffer.from('"payload"'),
    timestamp: new Date('2025-01-01T00:00:00.000Z'),
    ...context,
  });

  beforeEach(() => {
    transformer = {
      transform: jest.fn().mockImplementation(({ topic, deduplicationId }) => ({
        request: {
          topic: `forwarded-${topic}`,
          data: { deduplicationId },
          attributes: {},
        },
        payloadBytes: 10,
        isJsonPayload: true,
      })),
    };

    pubsubClient = {
      publish: jest.fn().mockResolvedValue('message-id'),
    };

    deviceService = {
      findByUsername: jest.fn().mockResolvedValue(null),
    } as unknown as { findByUsername: jest.Mock };

    createService();
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    jest.clearAllMocks();
  });

  it('publishes transformed messages through the Pub/Sub client', async () => {
    service.forwardMessage(buildContext());

    await flushQueue();
    await flushQueue();

    expect(transformer.transform).toHaveBeenCalledWith(expect.objectContaining({
      topic: 'event',
      username: 'device-1',
    }));
    expect(pubsubClient.publish).toHaveBeenCalledWith(expect.objectContaining({
      topic: 'forwarded-event',
    }));

    const metrics = service.getMetrics();
    expect(metrics.forwarded).toBe(1);
    expect(metrics.received).toBe(1);
  });

  it('skips duplicate messages within the deduplication window', async () => {
    service.forwardMessage(buildContext());
    await flushQueue();
    await flushQueue();
    expect(pubsubClient.publish).toHaveBeenCalledTimes(1);

    pubsubClient.publish.mockClear();
    service.forwardMessage(buildContext());
    await flushQueue();

    expect(pubsubClient.publish).not.toHaveBeenCalled();
    expect(service.getMetrics().duplicates).toBe(1);
  });

  it('drops messages when the queue is at capacity', async () => {
    await service.onModuleDestroy();
    createService({ mqttForwarderQueueCapacity: 1, mqttForwarderMaxConcurrency: 1 });

    service.forwardMessage(buildContext({ payload: Buffer.from('"first"') }));
    service.forwardMessage(buildContext({ payload: Buffer.from('"second"') }));

    await flushQueue();
    await flushQueue();

    expect(pubsubClient.publish).toHaveBeenCalledTimes(1);
    expect(service.getMetrics().dropped).toBe(1);
  });

  it('retries failed publications with exponential backoff', async () => {
    pubsubClient.publish
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValueOnce('message-id-2');

    await service.onModuleDestroy();
    createService({ mqttForwarderRetryBackoffMs: 20, mqttForwarderMaxAttempts: 2 });

    service.forwardMessage(buildContext());

    await flushQueue();
    await flushQueue();
    expect(pubsubClient.publish).toHaveBeenCalledTimes(1);

    await sleep(30);
    await flushQueue();
    await flushQueue();

    expect(pubsubClient.publish).toHaveBeenCalledTimes(2);

    const metrics = service.getMetrics();
    expect(metrics.retried).toBe(1);
    expect(metrics.failed).toBe(0);
    expect(metrics.forwarded).toBe(1);
  });

  it('records permanent failures after exhausting retry attempts', async () => {
    pubsubClient.publish.mockRejectedValue(new Error('permanent'));

    await service.onModuleDestroy();
    createService({ mqttForwarderRetryBackoffMs: 5, mqttForwarderMaxAttempts: 2 });

    service.forwardMessage(buildContext());

    await flushQueue();
    await flushQueue();

    await sleep(15);
    await flushQueue();
    await flushQueue();

    expect(service.getMetrics().failed).toBe(1);
    expect(pubsubClient.publish).toHaveBeenCalledTimes(2);
  });
});
