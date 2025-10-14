import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { IClientOptions, MqttClient } from 'mqtt';
import { MqttBrokerService } from './mqtt-broker.service';
import { MqttAuthService } from './mqtt-auth.service';
import { MqttAuthorizationService } from './mqtt-authorization.service';
import { DeviceActivityService } from '../../device/services/device-activity.service';
import { MqttMessageForwarderService } from './mqtt-message-forwarder.service';
import { connectTestClient, endClient, getFreePort, waitFor } from '../test-utils/mqtt-test.utils';
import { ConnectionRegistryService } from './connection-registry.service';

type DeviceActivityServiceMock = {
  recordAuthSuccess: jest.Mock;
  recordAuthFailure: jest.Mock;
  recordConnection: jest.Mock;
  recordDisconnection: jest.Mock;
  recordSubscription: jest.Mock;
  recordUnsubscribe: jest.Mock;
  recordPublish: jest.Mock;
  resolveDeviceByUsername: jest.Mock;
};

describe('MqttBrokerService', () => {
  let module: TestingModule;
  let service: MqttBrokerService;
  let authService: { authenticateClient: jest.Mock };
  let authorizationService: {
    authorizeSubscription: jest.Mock;
    authorizePublish: jest.Mock;
  };
  let deviceActivityService: DeviceActivityServiceMock;
  let messageForwarder: { forwardMessage: jest.Mock };
  let connectionRegistry: {
    registerClient: jest.Mock;
    removeClient: jest.Mock;
    cleanupLocalConnections: jest.Mock;
    resolveInstance: jest.Mock;
    isLocalInstance: jest.Mock;
    getLocalInstanceIp: jest.Mock;
  };

  let tcpPort: number;
  let wsPort: number;

  const clients: MqttClient[] = [];

  const connectClient = (overrides: Partial<IClientOptions> = {}) =>
    connectTestClient(tcpPort, clients, { password: 'password', ...overrides });

  beforeEach(async () => {
    tcpPort = await getFreePort();
    wsPort = await getFreePort();

    connectionRegistry = {
      registerClient: jest.fn().mockResolvedValue(undefined),
      removeClient: jest.fn().mockResolvedValue(undefined),
      cleanupLocalConnections: jest.fn().mockResolvedValue(undefined),
      resolveInstance: jest.fn().mockResolvedValue('127.0.0.1'),
      isLocalInstance: jest.fn().mockReturnValue(true),
      getLocalInstanceIp: jest.fn().mockReturnValue('127.0.0.1'),
    };

    module = await Test.createTestingModule({
      providers: [
        MqttBrokerService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn((key: string, defaultValue?: unknown) => {
              const configMap: Record<string, unknown> = {
                mqttTcpPort: tcpPort,
                mqttWsPort: wsPort,
                mqttTlsPort: 0,
                mqttWssPort: 0,
              };
              return key in configMap ? configMap[key] : defaultValue;
            }),
          },
        },
        {
          provide: MqttAuthService,
          useValue: {
            authenticateClient: jest.fn().mockResolvedValue({
              allow: true,
              superuser: false,
              reason: 'Allowed',
            }),
          },
        },
        {
          provide: MqttAuthorizationService,
          useValue: {
            authorizeSubscription: jest.fn().mockResolvedValue({
              allow: true,
              qos: 0,
              reason: 'Allowed',
            }),
            authorizePublish: jest.fn().mockResolvedValue({
              allow: true,
              qos: 0,
              reason: 'Allowed',
            }),
          },
        },
        {
          provide: DeviceActivityService,
          useValue: {
            recordAuthSuccess: jest.fn(),
            recordAuthFailure: jest.fn(),
            recordConnection: jest.fn(),
            recordDisconnection: jest.fn(),
            recordSubscription: jest.fn(),
            recordUnsubscribe: jest.fn(),
            recordPublish: jest.fn(),
            resolveDeviceByUsername: jest.fn().mockResolvedValue({
              id: 'device-1',
              deviceName: 'test-device',
            }),
          },
        },
        {
          provide: MqttMessageForwarderService,
          useValue: {
            forwardMessage: jest.fn(),
          },
        },
        {
          provide: ConnectionRegistryService,
          useValue: connectionRegistry,
        },
      ],
    }).compile();

    service = module.get<MqttBrokerService>(MqttBrokerService);
    authService = module.get(MqttAuthService) as unknown as typeof authService;
    authorizationService = module.get(MqttAuthorizationService) as unknown as typeof authorizationService;
    deviceActivityService = module.get(DeviceActivityService) as DeviceActivityServiceMock;
    messageForwarder = module.get(MqttMessageForwarderService) as unknown as {
      forwardMessage: jest.Mock;
    };
  });

  afterEach(async () => {
    await Promise.all(clients.splice(0).map((client) => endClient(client).catch(() => undefined)));

    if (service) {
      await service.onModuleDestroy().catch(() => undefined);
    }

    if (module) {
      await module.close();
    }
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should start the broker and accept client connections', async () => {
    await service.onModuleInit();

    expect(service.isRunning).toBe(true);

    const client = await connectClient();
    expect(client.connected).toBe(true);

    await waitFor(() => {
      expect(authService.authenticateClient).toHaveBeenCalledWith(
        expect.objectContaining({
          clientId: 'test-device',
          username: 'test-device',
        }),
      );
    });

    await waitFor(() => {
      expect(deviceActivityService.resolveDeviceByUsername).toHaveBeenCalledWith('test-device');
      expect(deviceActivityService.recordConnection).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'device-1' }),
        expect.any(String),
      );
      expect(deviceActivityService.recordDisconnection).not.toHaveBeenCalled();
    });
  });

  it('should publish messages that connected clients receive', async () => {
    await service.onModuleInit();

    const client = await connectClient();

    const commandTopic = `command/${client.options?.username ?? 'test-device'}`;

    await new Promise<void>((resolve, reject) => {
      client.subscribe(commandTopic, { qos: 0 }, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });

    await waitFor(() => {
      expect(authorizationService.authorizeSubscription).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ topicFilter: commandTopic }),
      );
    });

    const payload = 'hello world';
    const received = new Promise<string>((resolve) => {
      client.once('message', (_topic, message) => resolve(message.toString()));
    });

    await service.publishMessage(commandTopic, payload);

    await expect(received).resolves.toBe(payload);
  });

  it('forwards client publish events to the forwarder', async () => {
    await service.onModuleInit();

    const client = await connectClient();

    const payload = JSON.stringify({ temperature: 21.5 });

    await new Promise<void>((resolve, reject) => {
      client.publish('event', payload, { qos: 0 }, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });

    await waitFor(() => {
      expect(messageForwarder.forwardMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          username: 'test-device',
          topic: 'event',
        }),
      );
    });
  });

  it('should throw when publishing while broker is stopped', async () => {
    await expect(service.publishMessage('test/topic', 'payload')).rejects.toThrow(
      'MQTT broker is not running',
    );
  });

  it('should report running status accurately', async () => {
    expect(service.isRunning).toBe(false);

    await service.onModuleInit();
    expect(service.isRunning).toBe(true);

    await service.onModuleDestroy();
    expect(service.isRunning).toBe(false);
  });

  it('should expose broker configuration through getStatus', async () => {
    await service.onModuleInit();

    const status = service.getStatus();
    expect(status).toMatchObject({
      running: true,
      config: expect.objectContaining({ tcpPort, wsPort }),
    });
  });

  it('should propagate startup errors', async () => {
    const startSpy = jest
      .spyOn((service as unknown as { mqttServer: { start: () => Promise<void> } }).mqttServer, 'start')
      .mockRejectedValueOnce(new Error('Failed to start broker'));

    await expect(service.onModuleInit()).rejects.toThrow('Failed to start broker');

    startSpy.mockRestore();
  });

  it('should propagate shutdown errors when broker is running', async () => {
    await service.onModuleInit();

    const stopSpy = jest
      .spyOn((service as unknown as { mqttServer: { stop: () => Promise<void> } }).mqttServer, 'stop')
      .mockRejectedValueOnce(new Error('Failed to stop broker'));

    await expect(service.onModuleDestroy()).rejects.toThrow('Failed to stop broker');

    stopSpy.mockRestore();
  });
});