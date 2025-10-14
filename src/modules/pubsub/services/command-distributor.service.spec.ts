import { Message } from '@google-cloud/pubsub';
import { QoS } from 'rmqtt-js';
import { CommandDistributorService } from './command-distributor.service';
import { MqttBrokerService } from '@/modules/mqtt/services/mqtt-broker.service';
import { DeviceService } from '@/modules/device/services/device.service';
import { ConnectionRegistryService } from '@/modules/mqtt/services/connection-registry.service';

describe('CommandDistributorService', () => {
  const configValues = {
    pubsubCommandTopic: 'command-topic',
    pubsubCommandSubscription: 'command-subscription',
    pubsubCommandAckDeadlineSeconds: 20,
    pubsubCommandMaxMessages: 5,
    pubsubCommandMaxDeliveryAttempts: 3,
  } as const;

  let pubsubClient: {
    ensureTopic: jest.Mock;
    registerSubscriber: jest.Mock;
    removeSubscriber: jest.Mock;
  };
  let mqttBroker: {
    publishMessage: jest.Mock;
    isRunning: boolean;
  };
  let deviceService: {
    findByUsername: jest.Mock;
  };
  let connectionRegistry: {
    resolveInstance: jest.Mock;
    isLocalInstance: jest.Mock;
    removeClient: jest.Mock;
  };
  let configService: {
    get: jest.Mock;
  };
  let moduleRef: {
    get: jest.Mock;
  };
  let service: CommandDistributorService;
  let subscriberHandler: ((message: Message) => Promise<void>) | undefined;
  const originalFetch = global.fetch;

  beforeEach(() => {
    subscriberHandler = undefined;

    pubsubClient = {
      ensureTopic: jest.fn().mockResolvedValue(undefined),
      registerSubscriber: jest.fn().mockImplementation((_request, handler) => {
        subscriberHandler = handler;
        return Promise.resolve({} as any);
      }),
      removeSubscriber: jest.fn().mockResolvedValue(undefined),
    };

    mqttBroker = {
      publishMessage: jest.fn().mockResolvedValue(undefined),
      isRunning: true,
    };

    deviceService = {
      findByUsername: jest.fn(),
    };

    connectionRegistry = {
      resolveInstance: jest.fn().mockResolvedValue('127.0.0.1'),
      isLocalInstance: jest.fn().mockReturnValue(true),
      removeClient: jest.fn().mockResolvedValue(undefined),
    };

    configService = {
      get: jest.fn((key: keyof typeof configValues | string) => {
        if (key in configValues) {
          return configValues[key as keyof typeof configValues];
        }

        if (key === 'apiPort') {
          return 3000;
        }

        return undefined;
      }),
    } as any;

    moduleRef = {
      get: jest.fn((token: unknown) => {
        if (token === MqttBrokerService) {
          return mqttBroker as any;
        }

        if (token === DeviceService) {
          return deviceService as any;
        }

        return undefined;
      }),
    };

    service = new CommandDistributorService(
      pubsubClient as any,
      moduleRef as any,
      connectionRegistry as any,
      configService as any,
    );
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  const createMessage = (overrides: Partial<Message> = {}): Message =>
    ({
      id: 'test-message',
      data: Buffer.from('command-payload'),
      attributes: {
        deviceUsername: 'device-user',
      },
      deliveryAttempt: 1,
      ...overrides,
    } as unknown as Message);

  it('registers the Pub/Sub subscriber on module init', async () => {
    await service.onModuleInit();

    expect(pubsubClient.ensureTopic).toHaveBeenCalledWith(configValues.pubsubCommandTopic, true);
    expect(pubsubClient.registerSubscriber).toHaveBeenCalledWith(
      {
        name: configValues.pubsubCommandSubscription,
        topic: configValues.pubsubCommandTopic,
        enableMessageOrdering: true,
        subscriptionOptions: {
          flowControl: {
            maxMessages: configValues.pubsubCommandMaxMessages,
          },
        },
        createOptions: {
          ackDeadlineSeconds: configValues.pubsubCommandAckDeadlineSeconds,
          enableMessageOrdering: true,
        },
      },
      expect.any(Function),
    );
  });

  it('publishes commands to MQTT when device is active', async () => {
    await service.onModuleInit();
    const message = createMessage();

    deviceService.findByUsername.mockResolvedValue({
      deviceName: 'device-one',
      username: 'device-user',
      isActive: true,
    });

    await subscriberHandler!(message);

  expect(connectionRegistry.resolveInstance).toHaveBeenCalledWith('device-user');
    expect(deviceService.findByUsername).toHaveBeenCalledWith('device-user');
    expect(mqttBroker.publishMessage).toHaveBeenCalledTimes(1);
    const [topic, payload, options] = mqttBroker.publishMessage.mock.calls[0];
    expect(topic).toBe('command/device-one');
    expect(Buffer.isBuffer(payload)).toBe(true);
    expect(payload.toString()).toBe('command-payload');
    expect(options).toEqual({ qos: QoS.AtLeastOnce, retain: false });
  });

  it('skips messages without a device username', async () => {
    await service.onModuleInit();
    const message = createMessage({ attributes: {} });

    await subscriberHandler!(message);

    expect(deviceService.findByUsername).not.toHaveBeenCalled();
    expect(mqttBroker.publishMessage).not.toHaveBeenCalled();
  });

  it('skips messages targeting inactive devices', async () => {
    await service.onModuleInit();
    deviceService.findByUsername.mockResolvedValue({
      deviceName: 'device-one',
      username: 'device-user',
      isActive: false,
    });

    await subscriberHandler!(createMessage());

    expect(mqttBroker.publishMessage).not.toHaveBeenCalled();
  });

  it('ignores messages when the device is offline', async () => {
    await service.onModuleInit();
    connectionRegistry.resolveInstance.mockResolvedValueOnce(null).mockResolvedValueOnce(null);

    deviceService.findByUsername.mockResolvedValue({
      deviceName: 'device-one',
      username: 'device-user',
      isActive: true,
    });

    await subscriberHandler!(createMessage());

    expect(connectionRegistry.resolveInstance).toHaveBeenCalledWith('device-user');
    expect(mqttBroker.publishMessage).not.toHaveBeenCalled();
  });

  it('forwards messages to a remote instance', async () => {
    await service.onModuleInit();
    const fetchSpy = jest.fn().mockResolvedValue({ ok: true, text: jest.fn().mockResolvedValue('') } as unknown as Response);
    global.fetch = fetchSpy as unknown as typeof fetch;

    connectionRegistry.resolveInstance.mockResolvedValueOnce('10.0.0.5');
    connectionRegistry.isLocalInstance.mockReturnValue(false);

    deviceService.findByUsername.mockResolvedValue({
      deviceName: 'device-one',
      username: 'device-user',
      isActive: true,
    });

    await subscriberHandler!(createMessage());

    expect(fetchSpy).toHaveBeenCalledWith(
      'http://10.0.0.5:3000/api/v1/internal/command',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(mqttBroker.publishMessage).not.toHaveBeenCalled();
  });

  it('throws to trigger retry when MQTT publish fails', async () => {
    await service.onModuleInit();
    const error = new Error('broker-offline');
    mqttBroker.publishMessage.mockRejectedValue(error);
    deviceService.findByUsername.mockResolvedValue({
      deviceName: 'device-one',
      username: 'device-user',
      isActive: true,
    });

    connectionRegistry.resolveInstance.mockResolvedValueOnce('127.0.0.1');
    connectionRegistry.isLocalInstance.mockReturnValue(true);

    await expect(subscriberHandler!(createMessage())).rejects.toThrow('broker-offline');
  });

  it('drops messages after exceeding max delivery attempts', async () => {
    await service.onModuleInit();
    const message = createMessage({ deliveryAttempt: configValues.pubsubCommandMaxDeliveryAttempts + 1 });

    await subscriberHandler!(message);

    expect(deviceService.findByUsername).not.toHaveBeenCalled();
    expect(mqttBroker.publishMessage).not.toHaveBeenCalled();
  });

  it('removes the subscriber on shutdown', async () => {
    await service.onModuleInit();
    await service.onModuleDestroy();

    expect(pubsubClient.removeSubscriber).toHaveBeenCalledWith(configValues.pubsubCommandSubscription);
  });
});