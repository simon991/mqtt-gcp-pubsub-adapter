import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { IClientOptions, MqttClient } from 'mqtt';
import { MqttAuthService } from './mqtt-auth.service';
import { MqttBrokerService } from './mqtt-broker.service';
import { MqttAuthorizationService } from './mqtt-authorization.service';
import { DeviceService } from '../../device/services/device.service';
import type { AuthenticationRequest } from 'rmqtt-js';
import {
  connectTestClient,
  endClient,
  expectConnectionFailure,
  getFreePort,
  waitFor,
} from '../test-utils/mqtt-test.utils';

describe('MqttAuthService', () => {
  describe('unit tests', () => {
    let service: MqttAuthService;
    let deviceService: DeviceService;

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
        ],
      }).compile();

      service = module.get<MqttAuthService>(MqttAuthService);
      deviceService = module.get<DeviceService>(DeviceService);

      jest.clearAllMocks();
    });

    it('should be defined', () => {
      expect(service).toBeDefined();
    });

    describe('authenticateClient', () => {
    it('should authenticate valid device credentials', async () => {
      const authRequest = createAuthRequest({});
      (deviceService.validateCredentials as jest.Mock).mockResolvedValue(true);

      const result = await service.authenticateClient(authRequest);

      expect(result).toEqual({
        allow: true,
        superuser: false,
        reason: 'Valid device credentials',
      });
      expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
    });

    it('should reject authentication for invalid credentials', async () => {
      const authRequest = createAuthRequest({});
      (deviceService.validateCredentials as jest.Mock).mockResolvedValue(false);

      const result = await service.authenticateClient(authRequest);

      expect(result).toEqual({
        allow: false,
        superuser: false,
        reason: 'Invalid credentials or inactive device',
      });
      expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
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
    });

    it('should reject authentication for missing credentials', async () => {
      const authRequestNoUsername = createAuthRequest({
        username: undefined as any,
      });

      const result = await service.authenticateClient(authRequestNoUsername);

      expect(result).toEqual({
        allow: false,
        superuser: false,
        reason: 'Username and password are required',
      });
      expect(deviceService.validateCredentials).not.toHaveBeenCalled();
    });

    it('should reject authentication for missing password', async () => {
      const authRequestNoPassword = createAuthRequest({
        password: undefined as any,
      });

      const result = await service.authenticateClient(authRequestNoPassword);

      expect(result).toEqual({
        allow: false,
        superuser: false,
        reason: 'Username and password are required',
      });
      expect(deviceService.validateCredentials).not.toHaveBeenCalled();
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
    });
  });

  });

  describe('broker integration', () => {
    let moduleRef: TestingModule;
    let brokerService: MqttBrokerService;
    let deviceService: { validateCredentials: jest.Mock };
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

      moduleRef = await Test.createTestingModule({
        providers: [
          MqttBrokerService,
          MqttAuthService,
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
        ],
      }).compile();

      brokerService = moduleRef.get<MqttBrokerService>(MqttBrokerService);
      deviceService = moduleRef.get(DeviceService) as unknown as { validateCredentials: jest.Mock };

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

      const client = await connectClient();
      expect(client.connected).toBe(true);

      await waitFor(() => {
        expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
      });
    });

    it('should reject connection for invalid credentials', async () => {
      deviceService.validateCredentials.mockResolvedValue(null);

  await expect(expectClientFailure()).resolves.toBeInstanceOf(Error);

      await waitFor(() => {
        expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
      });
    });

    it('should reject connection when username differs from clientId', async () => {
      await expect(
  expectClientFailure({ username: 'different-username' }),
      ).resolves.toBeInstanceOf(Error);

      expect(deviceService.validateCredentials).not.toHaveBeenCalled();
    });

    it('should reject connection for missing username', async () => {
      await expect(
  expectClientFailure({ username: undefined }),
      ).resolves.toBeInstanceOf(Error);

      expect(deviceService.validateCredentials).not.toHaveBeenCalled();
    });

    it('should reject connection for missing password', async () => {
      await expect(
  expectClientFailure({ password: undefined }),
      ).resolves.toBeInstanceOf(Error);

      expect(deviceService.validateCredentials).not.toHaveBeenCalled();
    });

    it('should reject connection when device service throws', async () => {
      deviceService.validateCredentials.mockRejectedValue(new Error('Database down'));

  await expect(expectClientFailure()).resolves.toBeInstanceOf(Error);

      await waitFor(() => {
        expect(deviceService.validateCredentials).toHaveBeenCalledWith('test-device', 'test-password');
      });
    });
  });
});