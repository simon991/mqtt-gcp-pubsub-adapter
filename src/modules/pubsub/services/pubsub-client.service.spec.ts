import { PubsubClientService } from './pubsub-client.service';
import { PubsubConfig } from '@/config/pubsub.config';
import { PubsubSubscriptionRequest } from '../interfaces/pubsub-client.interface';
import { Message } from '@google-cloud/pubsub';

describe('PubsubClientService', () => {
  let service: PubsubClientService;
  let config: PubsubConfig;
  let mockClient: any;
  let mockTopic: any;
  let mockSubscription: any;
  let circuitBreaker: { execute: jest.Mock };
  let listeners: Record<string, Array<(...args: any[]) => void>>;

  beforeEach(() => {
    listeners = {};

    mockSubscription = {
      name: 'projects/test/subscriptions/example-sub',
      exists: jest.fn().mockResolvedValue([true]),
      on: jest.fn().mockImplementation((event: string, handler: (...args: any[]) => void) => {
        listeners[event] = listeners[event] || [];
        listeners[event].push(handler);
        return mockSubscription;
      }),
      removeListener: jest.fn().mockImplementation((event: string, handler: (...args: any[]) => void) => {
        listeners[event] = (listeners[event] || []).filter((existing) => existing !== handler);
      }),
      close: jest.fn().mockResolvedValue(undefined),
    };

    mockTopic = {
      exists: jest.fn().mockResolvedValue([true]),
      create: jest.fn().mockResolvedValue([undefined]),
      publishMessage: jest.fn().mockResolvedValue('message-id'),
      subscription: jest.fn().mockReturnValue(mockSubscription),
      createSubscription: jest.fn().mockResolvedValue([mockSubscription]),
    };

    mockClient = {
      topic: jest.fn().mockReturnValue(mockTopic),
      getTopics: jest.fn().mockResolvedValue([[]]),
      subscription: jest.fn().mockReturnValue(mockSubscription),
      close: jest.fn().mockResolvedValue(undefined),
    };

    config = {
      projectId: 'test-project',
      emulatorHost: undefined,
      retry: {
        maxRetries: 1,
        requestTimeoutMs: 500,
        backoffMs: 1,
      },
      circuitBreaker: {
        failureThreshold: 3,
        resetTimeoutMs: 50,
      },
      healthCheck: {
        timeoutMs: 500,
      },
    };

    circuitBreaker = {
      execute: jest.fn((operation: () => Promise<unknown>) => operation()),
    };

    service = new PubsubClientService(mockClient, config, circuitBreaker as any);
  });

  it('publishes JSON payloads as buffers', async () => {
    await service.publish({ topic: 'topic-name', data: { foo: 'bar' } });

    expect(mockClient.topic).toHaveBeenCalledWith('topic-name', undefined);
    expect(mockTopic.publishMessage).toHaveBeenCalledTimes(1);
    const payload = mockTopic.publishMessage.mock.calls[0][0];
    expect(Buffer.isBuffer(payload.data)).toBe(true);
    expect(payload.data.toString()).toBe(JSON.stringify({ foo: 'bar' }));
  });

  it('creates subscriptions when missing', async () => {
    mockSubscription.exists.mockResolvedValueOnce([false]);

    const request: PubsubSubscriptionRequest = {
      name: 'projects/test/subscriptions/missing',
      topic: 'topic-name',
    };

    await service.ensureSubscription(request);

    expect(mockTopic.createSubscription).toHaveBeenCalledWith(request.name, undefined);
    expect(mockSubscription.exists).toHaveBeenCalled();
  });

  it('enables message ordering when ensuring ordered topics and subscriptions', async () => {
    mockTopic.exists.mockResolvedValueOnce([false]);
    await service.ensureTopic('ordered-topic', true);

    expect(mockClient.topic).toHaveBeenCalledWith('ordered-topic', { messageOrdering: true });

    const request: PubsubSubscriptionRequest = {
      name: 'projects/test/subscriptions/ordered',
      topic: 'ordered-topic',
      enableMessageOrdering: true,
    };

    mockSubscription.exists.mockResolvedValueOnce([false]);
    await service.ensureSubscription(request);

    expect(mockTopic.createSubscription).toHaveBeenCalledWith(request.name, { enableMessageOrdering: true });
  });

  it('acks messages when the handler succeeds', async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    await service.registerSubscriber({ name: mockSubscription.name, topic: 'topic-name' }, handler);

    const messageHandler = listeners['message'][0];
    const ack = jest.fn();
    const nack = jest.fn();

    await messageHandler({ ack, nack } as unknown as Message);

    expect(handler).toHaveBeenCalled();
    expect(ack).toHaveBeenCalled();
    expect(nack).not.toHaveBeenCalled();
  });

  it('nacks messages when the handler throws', async () => {
    const handler = jest.fn().mockRejectedValue(new Error('boom'));
    await service.registerSubscriber({ name: mockSubscription.name, topic: 'topic-name' }, handler);

    const messageHandler = listeners['message'][0];
    const ack = jest.fn();
    const nack = jest.fn();

    await messageHandler({ ack, nack } as unknown as Message);

    expect(ack).not.toHaveBeenCalled();
    expect(nack).toHaveBeenCalled();
  });

  it('performs health checks via Pub/Sub client', async () => {
    await service.checkHealth();
    expect(mockClient.getTopics).toHaveBeenCalledWith({ pageSize: 1 });
  });

  it('verifies subscription health when registered locally', async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    await service.registerSubscriber({ name: mockSubscription.name, topic: 'topic-name' }, handler);

    await expect(service.checkSubscriptionsHealth([mockSubscription.name])).resolves.toBeUndefined();
    expect(mockSubscription.exists).toHaveBeenCalled();
  });

  it('fails subscription health check when subscription is missing', async () => {
    mockSubscription.exists.mockResolvedValueOnce([false]);

    await expect(service.checkSubscriptionsHealth(['projects/test/subscriptions/missing'])).rejects.toThrow(
      /does not exist/,
    );
  });

  it('fails subscription health check when handler is not registered', async () => {
    await expect(service.checkSubscriptionsHealth([mockSubscription.name])).rejects.toThrow(/not registered/);
  });

  it('cleans up subscriptions and closes the client on shutdown', async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    await service.registerSubscriber({ name: mockSubscription.name, topic: 'topic-name' }, handler);

    await service.shutdown();

    expect(mockSubscription.removeListener).toHaveBeenCalledWith('message', expect.any(Function));
    expect(mockSubscription.removeListener).toHaveBeenCalledWith('error', expect.any(Function));
    expect(mockSubscription.close).toHaveBeenCalled();
    expect(mockClient.close).toHaveBeenCalled();
  });

  it('closes the subscription when removing a subscriber', async () => {
    const handler = jest.fn().mockResolvedValue(undefined);
    await service.registerSubscriber({ name: mockSubscription.name, topic: 'topic-name' }, handler);

    await service.removeSubscriber(mockSubscription.name);

    expect(mockSubscription.close).toHaveBeenCalledTimes(1);
    const subscriptions = (service as unknown as { subscriptions: Map<string, unknown> }).subscriptions;
    expect(subscriptions.has(mockSubscription.name)).toBe(false);
  });
});
