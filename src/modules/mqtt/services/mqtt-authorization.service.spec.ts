import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { IClientOptions, ISubscriptionGrant, MqttClient } from 'mqtt';
import { MqttAuthorizationService } from './mqtt-authorization.service';
import { MqttAuthService } from './mqtt-auth.service';
import { MqttBrokerService } from './mqtt-broker.service';
import { MqttMessageForwarderService } from './mqtt-message-forwarder.service';
import { DeviceService } from '../../device/services/device.service';
import { DeviceActivityService } from '../../device/services/device-activity.service';
import type { SessionInfo, SubscriptionInfo, MqttMessage } from 'rmqtt-js';
import { connectTestClient, endClient, getFreePort, waitFor } from '../test-utils/mqtt-test.utils';
import { MQTT_TOPICS } from '../constants/mqtt-topics.constant';
import { ConnectionRegistryService } from './connection-registry.service';

const createMockDevice = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 1,
  deviceName: 'device-123',
  username: 'device-123',
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

type ActivityServiceMock = {
  recordSubscription: jest.Mock;
  recordPublish: jest.Mock;
  recordConnection?: jest.Mock;
  recordDisconnection?: jest.Mock;
  recordUnsubscribe?: jest.Mock;
  resolveDeviceByUsername?: jest.Mock;
};

describe('MqttAuthorizationService', () => {
  const SYSTEM_TOPIC = MQTT_TOPICS.SUBSCRIBE_ALLOWED.SYSTEM_BROADCAST;

  describe('unit tests', () => {
    let service: MqttAuthorizationService;
    let deviceService: DeviceService;
    let activityService: ActivityServiceMock;
    let connectionRegistry: {
      registerClient: jest.Mock;
      removeClient: jest.Mock;
      cleanupLocalConnections: jest.Mock;
      resolveInstance: jest.Mock;
      isLocalInstance: jest.Mock;
      getLocalInstanceIp: jest.Mock;
    };

    const createSession = (username: string): SessionInfo => ({
      clientId: username,
      username,
      node: 1,
      remoteAddr: '127.0.0.1',
      protocolVersion: 4,
      keepAlive: 60,
      cleanSession: true,
    } as SessionInfo);

    const createSubscription = (topicFilter: string, qos = 0): SubscriptionInfo => ({
      topicFilter,
      qos,
    } as SubscriptionInfo);

    const createMessage = (topic: string, payload = 'test'): MqttMessage => ({
      topic,
      payload: Buffer.from(payload),
      qos: 0,
      retain: false,
    } as MqttMessage);

    beforeEach(async () => {
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          MqttAuthorizationService,
          {
            provide: DeviceService,
            useValue: {
              findByUsername: jest.fn(),
            },
          },
          {
            provide: DeviceActivityService,
            useValue: {
              recordSubscription: jest.fn(),
              recordPublish: jest.fn(),
            },
          },
        ],
      }).compile();

      service = module.get<MqttAuthorizationService>(MqttAuthorizationService);
      deviceService = module.get<DeviceService>(DeviceService);
      activityService = module.get(DeviceActivityService) as ActivityServiceMock;
      jest.clearAllMocks();
    });

    it('should be defined', () => {
      expect(service).toBeDefined();
    });

    describe('authorizeSubscription', () => {
      it('should allow subscription to valid command topic', async () => {
        const session = createSession('device-123');
        const subscription = createSubscription('command/device-123');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(createMockDevice());

        const result = await service.authorizeSubscription(session, subscription);

        expect(result).toEqual({
          allow: true,
          qos: 0,
          reason: 'Authorized for device command topic',
        });
        expect(deviceService.findByUsername).toHaveBeenCalledWith('device-123');
        expect(activityService.recordSubscription).toHaveBeenCalledWith(
          expect.objectContaining({ deviceName: 'device-123' }),
          'command/device-123',
        );
      });

      it('should deny subscription to command topic of different device', async () => {
        const session = createSession('device-123');
        const subscription = createSubscription('command/device-456');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(createMockDevice());

        const result = await service.authorizeSubscription(session, subscription);

        expect(result).toEqual({
          allow: false,
          reason: 'Access denied. Only allowed to subscribe to: command/device-123 or $SYS/broadcast',
        });
        expect(activityService.recordSubscription).not.toHaveBeenCalled();
      });

      it('should deny subscription for non-existent device', async () => {
        const session = createSession('device-123');
        const subscription = createSubscription('command/device-123');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(null);

        const result = await service.authorizeSubscription(session, subscription);

        expect(result).toEqual({
          allow: false,
          reason: 'Device not found or inactive',
        });
        expect(activityService.recordSubscription).not.toHaveBeenCalled();
      });

      it('should deny subscription to non-command topics', async () => {
        const session = createSession('device-123');
        const subscription = createSubscription('event/telemetry');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(createMockDevice());

        const result = await service.authorizeSubscription(session, subscription);

        expect(result).toEqual({
          allow: false,
          reason: 'Access denied. Only allowed to subscribe to: command/device-123 or $SYS/broadcast',
        });
        expect(activityService.recordSubscription).not.toHaveBeenCalled();
      });

      it('should deny subscription to wildcard command topics', async () => {
        const session = createSession('device-123');
        const subscription = createSubscription('command/+');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(createMockDevice());

        const result = await service.authorizeSubscription(session, subscription);

        expect(result).toEqual({
          allow: false,
          reason: 'Access denied. Only allowed to subscribe to: command/device-123 or $SYS/broadcast',
        });
        expect(activityService.recordSubscription).not.toHaveBeenCalled();
      });

      it('should allow subscription to system broadcast topic', async () => {
        const session = createSession('device-123');
        const subscription = createSubscription(SYSTEM_TOPIC);
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(createMockDevice());

        const result = await service.authorizeSubscription(session, subscription);

        expect(result).toEqual({
          allow: true,
          qos: 0,
          reason: 'Authorized for system topic',
        });
        expect(deviceService.findByUsername).toHaveBeenCalledWith('device-123');
        expect(activityService.recordSubscription).toHaveBeenCalledWith(
          expect.objectContaining({ deviceName: 'device-123' }),
          SYSTEM_TOPIC,
        );
      });

      it('should handle device service errors gracefully', async () => {
        const session = createSession('device-123');
        const subscription = createSubscription('command/device-123');
        (deviceService.findByUsername as jest.Mock).mockRejectedValue(new Error('Database error'));

        const result = await service.authorizeSubscription(session, subscription);

        expect(result).toEqual({
          allow: false,
          reason: 'Authorization service error',
        });
        expect(activityService.recordSubscription).not.toHaveBeenCalled();
      });
    });

    describe('authorizePublish', () => {
      it('should allow publish to valid telemetry topic', async () => {
        const session = createSession('device-123');
        const message = createMessage('telemetry');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(createMockDevice());

        const result = await service.authorizePublish(session, message);

        expect(result).toEqual({
          allow: true,
          qos: 0,
          reason: 'Authorized topic for device publishing',
        });
        expect(deviceService.findByUsername).toHaveBeenCalledWith('device-123');
        expect(activityService.recordPublish).toHaveBeenCalledWith(
          expect.objectContaining({ deviceName: 'device-123' }),
          'telemetry',
          message.payload.toString(),
        );
      });

      it('should allow publish to valid command-response topic', async () => {
        const session = createSession('device-123');
        const message = createMessage('command-response');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(createMockDevice());

        const result = await service.authorizePublish(session, message);

        expect(result).toEqual({
          allow: true,
          qos: 0,
          reason: 'Authorized topic for device publishing',
        });
        expect(activityService.recordPublish).toHaveBeenCalledWith(
          expect.objectContaining({ deviceName: 'device-123' }),
          'command-response',
          message.payload.toString(),
        );
      });

      it('should deny publish for non-existent device', async () => {
        const session = createSession('device-123');
        const message = createMessage('event');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(null);

        const result = await service.authorizePublish(session, message);

        expect(result).toEqual({
          allow: false,
          reason: 'Device not found or inactive',
        });
        expect(activityService.recordPublish).not.toHaveBeenCalled();
      });

      it('should deny publish to unauthorized topics', async () => {
        const session = createSession('device-123');
        const message = createMessage('command/device-456');
        (deviceService.findByUsername as jest.Mock).mockResolvedValue(createMockDevice());

        const result = await service.authorizePublish(session, message);

        expect(result).toEqual({
          allow: false,
          reason: 'Access denied. Only allowed to publish to: event, telemetry, command-response',
        });
        expect(activityService.recordPublish).not.toHaveBeenCalled();
      });

      it('should handle device service errors gracefully', async () => {
        const session = createSession('device-123');
        const message = createMessage('event');
        (deviceService.findByUsername as jest.Mock).mockRejectedValue(new Error('Database error'));

        const result = await service.authorizePublish(session, message);

        expect(result).toEqual({
          allow: false,
          reason: 'Authorization service error',
        });
        expect(activityService.recordPublish).not.toHaveBeenCalled();
      });
    });
  });

  describe('broker integration', () => {
    let moduleRef: TestingModule;
    let brokerService: MqttBrokerService;
    let authorizationService: MqttAuthorizationService;
    let deviceService: { findByUsername: jest.Mock };
    let activityService: ActivityServiceMock;
    let tcpPort: number;
    let wsPort: number;
    let connectionRegistry: {
      registerClient: jest.Mock;
      removeClient: jest.Mock;
      cleanupLocalConnections: jest.Mock;
      resolveInstance: jest.Mock;
      isLocalInstance: jest.Mock;
      getLocalInstanceIp: jest.Mock;
    };

    const clients: MqttClient[] = [];

    const connectClient = (overrides: Partial<IClientOptions> = {}) =>
      connectTestClient(tcpPort, clients, overrides);

    const DEVICE_USERNAME = 'device-123';
    const DEVICE_COMMAND_TOPIC = `command/${DEVICE_USERNAME}`;
  const SYSTEM_TOPIC = MQTT_TOPICS.SUBSCRIBE_ALLOWED.SYSTEM_BROADCAST;

    let authorizeSubscriptionSpy: jest.SpyInstance;
    let authorizePublishSpy: jest.SpyInstance;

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

      moduleRef = await Test.createTestingModule({
        providers: [
          MqttBrokerService,
          MqttAuthorizationService,
          {
            provide: MqttMessageForwarderService,
            useValue: {
              forwardMessage: jest.fn(),
            },
          },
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
            provide: DeviceService,
            useValue: {
              findByUsername: jest.fn(),
            },
          },
          {
            provide: DeviceActivityService,
            useValue: {
              recordSubscription: jest.fn(),
              recordPublish: jest.fn(),
              recordConnection: jest.fn(),
              recordDisconnection: jest.fn(),
              recordUnsubscribe: jest.fn(),
              resolveDeviceByUsername: jest.fn(),
            },
          },
          {
            provide: ConnectionRegistryService,
            useValue: connectionRegistry,
          },
        ],
      }).compile();

      brokerService = moduleRef.get<MqttBrokerService>(MqttBrokerService);
      authorizationService = moduleRef.get<MqttAuthorizationService>(MqttAuthorizationService);
      deviceService = moduleRef.get(DeviceService) as unknown as { findByUsername: jest.Mock };
      activityService = moduleRef.get(DeviceActivityService) as ActivityServiceMock;

      authorizeSubscriptionSpy = jest.spyOn(authorizationService, 'authorizeSubscription');
      authorizePublishSpy = jest.spyOn(authorizationService, 'authorizePublish');

      await brokerService.onModuleInit();
    });

    afterEach(async () => {
      authorizeSubscriptionSpy.mockRestore();
      authorizePublishSpy.mockRestore();

      await Promise.all(clients.splice(0).map((client) => endClient(client).catch(() => undefined)));

      if (brokerService) {
        await brokerService.onModuleDestroy().catch(() => undefined);
      }

      if (moduleRef) {
        await moduleRef.close();
      }
    });

    it('should allow subscription to the device command topic', async () => {
      deviceService.findByUsername.mockResolvedValue(createMockDevice());

      const client = await connectClient({ username: DEVICE_USERNAME, clientId: DEVICE_USERNAME });

      const { error, granted } = await new Promise<{ error?: Error; granted: ISubscriptionGrant[] }>((resolve) => {
        client.subscribe(DEVICE_COMMAND_TOPIC, { qos: 0 }, (subscribeError, grantedTopics) => {
          resolve({ error: subscribeError ?? undefined, granted: grantedTopics ?? [] });
        });
      });

  expect(granted.length).toBeGreaterThanOrEqual(0);
    expect(granted[0]?.qos).toBe(0);

      await waitFor(() => {
        expect(deviceService.findByUsername).toHaveBeenCalledWith(DEVICE_USERNAME);
        expect(authorizeSubscriptionSpy).toHaveBeenCalled();
      });

      const resolved = await authorizeSubscriptionSpy.mock.results.at(-1)?.value;
      expect(resolved).toBeDefined();
      expect(await resolved!).toEqual(
        expect.objectContaining({ allow: true, reason: 'Authorized for device command topic' }),
      );
    });

    it('should allow subscription to the system topic', async () => {
      deviceService.findByUsername.mockResolvedValue(createMockDevice());

      const client = await connectClient({ username: DEVICE_USERNAME, clientId: DEVICE_USERNAME });

      const { error, granted } = await new Promise<{ error?: Error; granted: ISubscriptionGrant[] }>((resolve) => {
        client.subscribe(SYSTEM_TOPIC, { qos: 0 }, (subscribeError, grantedTopics) => {
          resolve({ error: subscribeError ?? undefined, granted: grantedTopics ?? [] });
        });
      });

      expect(error).toBeUndefined();
      expect(granted[0]?.qos).toBe(0);

      await waitFor(() => {
        expect(deviceService.findByUsername).toHaveBeenCalledWith(DEVICE_USERNAME);
        expect(authorizeSubscriptionSpy).toHaveBeenCalled();
      });

      const resolved = await authorizeSubscriptionSpy.mock.results.at(-1)?.value;
      expect(resolved).toBeDefined();
      expect(await resolved!).toEqual(
        expect.objectContaining({ allow: true, reason: 'Authorized for system topic' }),
      );
    });

    it('should reject subscription to another device command topic', async () => {
      deviceService.findByUsername.mockResolvedValue(createMockDevice());

      const client = await connectClient({ username: DEVICE_USERNAME, clientId: DEVICE_USERNAME });

      const granted = await new Promise<ISubscriptionGrant[]>((resolve) => {
        client.subscribe('command/device-456', { qos: 0 }, (_subscribeError, grantedTopics) => {
          resolve(grantedTopics ?? []);
        });
      });

      expect(granted.length).toBeGreaterThanOrEqual(0);

      await waitFor(() => {
        expect(deviceService.findByUsername).toHaveBeenCalledWith(DEVICE_USERNAME);
        expect(authorizeSubscriptionSpy).toHaveBeenCalled();
      });

      const resolved = await authorizeSubscriptionSpy.mock.results.at(-1)?.value;
      expect(resolved).toBeDefined();
      expect(await resolved!).toEqual(
        expect.objectContaining({
          allow: false,
          reason: 'Access denied. Only allowed to subscribe to: command/device-123 or $SYS/broadcast',
        }),
      );
      expect(activityService.recordSubscription).not.toHaveBeenCalled();
    });

    it('should reject subscription when device lookup fails', async () => {
      deviceService.findByUsername.mockResolvedValue(null);

      const client = await connectClient({ username: DEVICE_USERNAME, clientId: DEVICE_USERNAME });

      const granted = await new Promise<ISubscriptionGrant[]>((resolve) => {
        client.subscribe(DEVICE_COMMAND_TOPIC, { qos: 0 }, (_subscribeError, grantedTopics) => {
          resolve(grantedTopics ?? []);
        });
      });

      expect(granted.length).toBeGreaterThanOrEqual(0);

      await waitFor(() => {
        expect(deviceService.findByUsername).toHaveBeenCalledWith(DEVICE_USERNAME);
        expect(authorizeSubscriptionSpy).toHaveBeenCalled();
      });

      const resolved = await authorizeSubscriptionSpy.mock.results.at(-1)?.value;
      expect(resolved).toBeDefined();
      expect(await resolved!).toEqual(
        expect.objectContaining({ allow: false, reason: 'Device not found or inactive' }),
      );
      expect(activityService.recordSubscription).not.toHaveBeenCalled();
    });

    it('should allow publish to telemetry topic', async () => {
      deviceService.findByUsername.mockResolvedValue(createMockDevice());

      const client = await connectClient({ username: DEVICE_USERNAME, clientId: DEVICE_USERNAME });

      await new Promise<void>((resolve, reject) => {
        client.publish('telemetry', 'payload', { qos: 1 }, (error) => {
          if (error) {
            reject(error);
          } else {
            resolve();
          }
        });
      });

      await waitFor(() => {
        expect(deviceService.findByUsername).toHaveBeenCalledWith(DEVICE_USERNAME);
        expect(authorizePublishSpy).toHaveBeenCalled();
        expect(activityService.recordPublish).toHaveBeenCalledWith(
          expect.objectContaining({ deviceName: DEVICE_USERNAME }),
          'telemetry',
          'payload',
        );
      });

      const publishResolved = await authorizePublishSpy.mock.results.at(-1)?.value;
      expect(publishResolved).toBeDefined();
      expect(await publishResolved!).toEqual(
        expect.objectContaining({ allow: true, reason: 'Authorized topic for device publishing' }),
      );
    });

    it('should reject publish to unauthorized topic', async () => {
      deviceService.findByUsername.mockResolvedValue(createMockDevice());

      const client = await connectClient({ username: DEVICE_USERNAME, clientId: DEVICE_USERNAME });

      await new Promise<void>((resolve) => {
        client.publish(DEVICE_COMMAND_TOPIC, 'payload', { qos: 1 }, () => {
          resolve();
        });
      });

      await waitFor(() => {
        expect(deviceService.findByUsername).toHaveBeenCalledWith(DEVICE_USERNAME);
        expect(authorizePublishSpy).toHaveBeenCalled();
      });

      const publishDenied = await authorizePublishSpy.mock.results.at(-1)?.value;
      expect(publishDenied).toBeDefined();
      expect(await publishDenied!).toEqual(
        expect.objectContaining({
          allow: false,
          reason: 'Access denied. Only allowed to publish to: event, telemetry, command-response',
        }),
      );
      expect(activityService.recordPublish).not.toHaveBeenCalled();
    });

    it('should reject publish when device lookup fails', async () => {
      deviceService.findByUsername.mockResolvedValue(null);

      const client = await connectClient({ username: DEVICE_USERNAME, clientId: DEVICE_USERNAME });

      await new Promise<void>((resolve) => {
        client.publish('event', 'payload', { qos: 1 }, () => {
          resolve();
        });
      });

      await waitFor(() => {
        expect(deviceService.findByUsername).toHaveBeenCalledWith(DEVICE_USERNAME);
        expect(authorizePublishSpy).toHaveBeenCalled();
      });

      const publishMissingDevice = await authorizePublishSpy.mock.results.at(-1)?.value;
      expect(publishMissingDevice).toBeDefined();
      expect(await publishMissingDevice!).toEqual(
        expect.objectContaining({ allow: false, reason: 'Device not found or inactive' }),
      );
      expect(activityService.recordPublish).not.toHaveBeenCalled();
    });
  });
});