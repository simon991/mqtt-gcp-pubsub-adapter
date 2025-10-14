import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { IClientOptions, MqttClient } from 'mqtt';
import { MqttAuthService } from './mqtt-auth.service';
import { MqttBrokerService } from './mqtt-broker.service';
import { MqttAuthorizationService } from './mqtt-authorization.service';
import { MqttMessageForwarderService } from './mqtt-message-forwarder.service';
import { DeviceService } from '../../device/services/device.service';
import { DeviceActivityService } from '../../device/services/device-activity.service';
import { ConnectionRegistryService } from './connection-registry.service';
import type { AuthenticationRequest } from 'rmqtt-js';
import {
  connectTestClient,
  endClient,
  expectConnectionFailure,
  getFreePort,
  waitFor,
} from '../test-utils/mqtt-test.utils';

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

describe('MqttAuthService', () => {
  describe('unit tests', () => {
    let service: MqttAuthService;
    let deviceService: DeviceService;
    let deviceActivityService: DeviceActivityServiceMock;

    const createAuthRequest = (partial: Partial<AuthenticationRequest>): AuthenticationRequest => ({
      clientId: 'test-device',
      username: 'test-device',
      password: 'test-password',
      remoteAddr: '127.0.0.1',
      protocolVersion: 4,
      keepAlive: 60,
      cleanSession: true,
      ...partial,
    });

    beforeEach(async () => {
      const module: TestingModule = await Test.createTestingModule({
        providers: [
          MqttAuthService,
          {
            provide: DeviceService,
            useValue: {
              validateCredentials: jest.fn(),
            },
          },
          {
            provide: DeviceActivityService,
            useValue: {
              recordAuthSuccess: jest.fn(),
              recordAuthFailure: jest.fn(),
            },
          },
        ],
      }).compile();

      service = module.get<MqttAuthService>(MqttAuthService);
      deviceService = module.get<DeviceService>(DeviceService);
      deviceActivityService = module.get(DeviceActivityService) as DeviceActivityServiceMock;

      jest.clearAllMocks();
    });

    it('should be defined', () => {
      expect(service).toBeDefined();
    });

    describe('authenticateClient', () => {
      it('should authenticate valid device credentials', async () => {
        const authRequest = createAuthRequest({});
        const device = { id: 'device-1', deviceName: 'test-device', isActive: true };
        (deviceService.validateCredentials as jest.Mock).mockResolvedValue(device);

        const result = await service.authenticateClient(authRequest);

        expect(result).toEqual({
          allow: true,
          superuser: false,
          reason: 'Valid device credentials',
        });
        expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
        expect(deviceActivityService.recordAuthSuccess).toHaveBeenCalledWith(device, '127.0.0.1');
        expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
      });

      it('should reject authentication for invalid credentials', async () => {
        const authRequest = createAuthRequest({});
        (deviceService.validateCredentials as jest.Mock).mockResolvedValue(null);

        const result = await service.authenticateClient(authRequest);

        expect(result).toEqual({
          allow: false,
          superuser: false,
          reason: 'Invalid credentials or inactive device',
        });
        expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
        expect(deviceActivityService.recordAuthFailure).toHaveBeenCalledWith(
          'test-device',
          '127.0.0.1',
          'Invalid credentials or inactive device',
        );
        expect(deviceActivityService.recordAuthSuccess).not.toHaveBeenCalled();
      });

      it('should reject authentication when username differs from clientId', async () => {
        const authRequest = createAuthRequest({
          username: 'different-username',
        });

        const result = await service.authenticateClient(authRequest);

        expect(result).toEqual({
          allow: false,
          superuser: false,
          reason: 'Client ID and username must match for device authentication',
        });
        expect(deviceService.validateCredentials).not.toHaveBeenCalled();
        expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
        expect(deviceActivityService.recordAuthSuccess).not.toHaveBeenCalled();
      });

      it('should reject authentication for missing credentials', async () => {
        const authRequestNoUsername = createAuthRequest({
          username: undefined as unknown as string,
        });

        const result = await service.authenticateClient(authRequestNoUsername);

        expect(result).toEqual({
          allow: false,
          superuser: false,
          reason: 'Username and password are required',
        });
        expect(deviceService.validateCredentials).not.toHaveBeenCalled();
        expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
      });

      it('should reject authentication for missing password', async () => {
        const authRequestNoPassword = createAuthRequest({
          password: undefined as unknown as string,
        });

        const result = await service.authenticateClient(authRequestNoPassword);

        expect(result).toEqual({
          allow: false,
          superuser: false,
          reason: 'Username and password are required',
        });
        expect(deviceService.validateCredentials).not.toHaveBeenCalled();
        expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
      });

      it('should handle authentication service errors gracefully', async () => {
        const authRequest = createAuthRequest({});
        const serviceError = new Error('Database connection failed');
        (deviceService.validateCredentials as jest.Mock).mockRejectedValue(serviceError);

        const result = await service.authenticateClient(authRequest);

        expect(result).toEqual({
          allow: false,
          superuser: false,
          reason: 'Authentication service error',
        });
        expect(deviceActivityService.recordAuthFailure).toHaveBeenCalledWith(
          'test-device',
          '127.0.0.1',
          'Authentication service error',
        );
        expect(deviceActivityService.recordAuthSuccess).not.toHaveBeenCalled();
      });

      it('should reject empty username', async () => {
        const authRequest = createAuthRequest({
          username: '',
        });

        const result = await service.authenticateClient(authRequest);

        expect(result).toEqual({
          allow: false,
          superuser: false,
          reason: 'Username and password are required',
        });
        expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
      });

      it('should reject empty password', async () => {
        const authRequest = createAuthRequest({
          password: '',
        });

        const result = await service.authenticateClient(authRequest);

        expect(result).toEqual({
          allow: false,
          superuser: false,
          reason: 'Username and password are required',
        });
        expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
      });
    });

  });

  describe('broker integration', () => {
    let moduleRef: TestingModule;
    let brokerService: MqttBrokerService;
    let deviceService: { validateCredentials: jest.Mock };
    let deviceActivityService: DeviceActivityServiceMock;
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
      connectTestClient(tcpPort, clients, overrides);

    const expectClientFailure = (overrides: Partial<IClientOptions> = {}) =>
      expectConnectionFailure(tcpPort, overrides);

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
          MqttAuthService,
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
            provide: DeviceService,
            useValue: {
              validateCredentials: jest.fn(),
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
              resolveDeviceByUsername: jest.fn().mockResolvedValue(null),
            },
          },
          {
            provide: ConnectionRegistryService,
            useValue: connectionRegistry,
          },
        ],
      }).compile();

      brokerService = moduleRef.get<MqttBrokerService>(MqttBrokerService);
      deviceService = moduleRef.get(DeviceService) as unknown as { validateCredentials: jest.Mock };
      deviceActivityService = moduleRef.get(DeviceActivityService) as DeviceActivityServiceMock;

      await brokerService.onModuleInit();
    });

    afterEach(async () => {
      await Promise.all(clients.splice(0).map((client) => endClient(client).catch(() => undefined)));

      if (brokerService) {
        await brokerService.onModuleDestroy().catch(() => undefined);
      }

      if (moduleRef) {
        await moduleRef.close();
      }
    });

    it('should allow connection with valid credentials', async () => {
      deviceService.validateCredentials.mockResolvedValue({ id: 'device-1', isActive: true });
      deviceActivityService.resolveDeviceByUsername.mockResolvedValue({ id: 'device-1' });

      const client = await connectClient();
      expect(client.connected).toBe(true);

      await waitFor(() => {
        expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
        expect(deviceActivityService.recordAuthSuccess).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'device-1' }),
          expect.any(String),
        );
      });

      await waitFor(() => {
        expect(deviceActivityService.recordConnection).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'device-1' }),
          expect.any(String),
        );
      });
    });

    it('should reject connection for invalid credentials', async () => {
      deviceService.validateCredentials.mockResolvedValue(null);

      await expect(expectClientFailure()).resolves.toBeInstanceOf(Error);

      await waitFor(() => {
        expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
        expect(deviceActivityService.recordAuthFailure).toHaveBeenCalledWith(
          'test-device',
          expect.any(String),
          'Invalid credentials or inactive device',
        );
        expect(deviceActivityService.recordAuthSuccess).not.toHaveBeenCalled();
      });
    });

    it('should reject connection when username differs from clientId', async () => {
      await expect(expectClientFailure({ username: 'different-username' })).resolves.toBeInstanceOf(Error);

      expect(deviceService.validateCredentials).not.toHaveBeenCalled();
      expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
      expect(deviceActivityService.recordAuthSuccess).not.toHaveBeenCalled();
    });

    it('should reject connection for missing username', async () => {
      await expect(expectClientFailure({ username: undefined })).resolves.toBeInstanceOf(Error);

      expect(deviceService.validateCredentials).not.toHaveBeenCalled();
      expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
    });

    it('should reject connection for missing password', async () => {
      await expect(expectClientFailure({ password: undefined })).resolves.toBeInstanceOf(Error);

      expect(deviceService.validateCredentials).not.toHaveBeenCalled();
      expect(deviceActivityService.recordAuthFailure).not.toHaveBeenCalled();
    });

    it('should reject connection when device service throws', async () => {
      deviceService.validateCredentials.mockRejectedValue(new Error('Database down'));

      await expect(expectClientFailure()).resolves.toBeInstanceOf(Error);

      await waitFor(() => {
        expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
        expect(deviceActivityService.recordAuthFailure).toHaveBeenCalledWith(
          'test-device',
          expect.any(String),
          'Authentication service error',
        );
      });
    });
  });
});