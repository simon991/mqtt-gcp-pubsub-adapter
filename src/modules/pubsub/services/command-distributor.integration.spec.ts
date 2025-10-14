import { Test, TestingModule } from '@nestjs/testing';
import { PubSub } from '@google-cloud/pubsub';
import { GenericContainer, StartedTestContainer, Wait } from 'testcontainers';
import { ConfigService } from '@nestjs/config';
import type { MqttClient } from 'mqtt';
import { QoS } from 'rmqtt-js';
import { CommandDistributorService } from './command-distributor.service';
import { PubsubClientService } from './pubsub-client.service';
import { PubsubCircuitBreakerService } from './pubsub-circuit-breaker.service';
import { PubsubConfig } from '@/config/pubsub.config';
import { PUBSUB_CLIENT, PUBSUB_CONFIG } from '../constants/pubsub.constants';
import { DeviceService } from '@/modules/device/services/device.service';
import { DeviceActivityService } from '@/modules/device/services/device-activity.service';
import { MqttBrokerService } from '@/modules/mqtt/services/mqtt-broker.service';
import { MqttAuthService } from '@/modules/mqtt/services/mqtt-auth.service';
import { MqttAuthorizationService } from '@/modules/mqtt/services/mqtt-authorization.service';
import { MqttMessageForwarderService } from '@/modules/mqtt/services/mqtt-message-forwarder.service';
import { ConnectionRegistryService } from '@/modules/mqtt/services/connection-registry.service';
import { connectTestClient, getFreePort, waitFor } from '@/modules/mqtt/test-utils/mqtt-test.utils';

process.env.TESTCONTAINERS_RYUK_DISABLED = process.env.TESTCONTAINERS_RYUK_DISABLED ?? 'true';

jest.setTimeout(60000);

describe('CommandDistributorService (integration)', () => {
  const projectId = 'test-project';
  let container: StartedTestContainer;
  let emulatorHost: string;
  let pubsub: PubSub | undefined;

  beforeAll(async () => {
    container = await new GenericContainer('google/cloud-sdk:emulators')
      .withExposedPorts(8085)
      .withWaitStrategy(Wait.forListeningPorts())
      .withCommand([
        'gcloud',
        'beta',
        'emulators',
        'pubsub',
        'start',
        '--host-port=0.0.0.0:8085',
        `--project=${projectId}`,
      ])
      .start();

    emulatorHost = `${container.getHost()}:${container.getMappedPort(8085)}`;
    process.env.PUBSUB_EMULATOR_HOST = emulatorHost;
    process.env.GOOGLE_CLOUD_PROJECT_ID = projectId;
  });

  afterAll(async () => {
    if (container) {
      await container.stop({ timeout: 10_000 });
    }

    delete process.env.PUBSUB_EMULATOR_HOST;
    delete process.env.GOOGLE_CLOUD_PROJECT_ID;
  });

  let moduleRef: TestingModule;
  let broker: MqttBrokerService;
  let distributor: CommandDistributorService;
  let mqttClients: MqttClient[] = [];

  const createConfigService = (config: Record<string, unknown>): ConfigService => {
    return {
      get: jest.fn((key: string, defaultValue?: unknown) => {
        if (key in config) {
          return config[key];
        }

        if (typeof defaultValue === 'object' && defaultValue !== null) {
          return undefined;
        }

        return defaultValue;
      }),
    } as unknown as ConfigService;
  };

  const createDeviceService = (): DeviceService => {
    return {
      findByUsername: jest.fn(async (username: string) => {
        if (username === 'test-device') {
          return {
            id: 1,
            deviceName: 'test-device',
            username: 'test-device',
            isActive: true,
          };
        }

        return null;
      }),
    } as unknown as DeviceService;
  };

  const createDeviceActivityService = (): DeviceActivityService => {
    const noop = jest.fn().mockResolvedValue(undefined);
    return {
      recordAuthSuccess: noop,
      recordAuthFailure: noop,
      recordConnection: noop,
      recordDisconnection: noop,
      recordSubscription: noop,
      recordUnsubscribe: noop,
      recordPublish: noop,
      resolveDeviceByUsername: jest.fn().mockResolvedValue({
        id: 1,
        deviceName: 'test-device',
      }),
    } as unknown as DeviceActivityService;
  };

  const createConnectionRegistry = (): ConnectionRegistryService => {
    return {
      resolveInstance: jest.fn(async () => '127.0.0.1'),
      isLocalInstance: jest.fn(() => true),
      removeClient: jest.fn().mockResolvedValue(undefined),
      registerClient: jest.fn().mockResolvedValue(undefined),
      cleanupLocalConnections: jest.fn().mockResolvedValue(undefined),
      getLocalInstanceIp: jest.fn().mockReturnValue('127.0.0.1'),
      onModuleInit: jest.fn().mockResolvedValue(undefined),
      onModuleDestroy: jest.fn().mockResolvedValue(undefined),
    } as unknown as ConnectionRegistryService;
  };

  const createPubsubConfig = (host: string): PubsubConfig => ({
    projectId,
    emulatorHost: host,
    retry: {
      maxRetries: 2,
      requestTimeoutMs: 2000,
      backoffMs: 100,
    },
    circuitBreaker: {
      failureThreshold: 5,
      resetTimeoutMs: 1000,
    },
    healthCheck: {
      timeoutMs: 1000,
    },
  });

  beforeEach(async () => {
    mqttClients = [];

    const tcpPort = await getFreePort();
    const wsPort = await getFreePort();
    const subscriptionName = `mqtt-command-distributor-${Date.now()}`;

    const configService = createConfigService({
      mqttTcpPort: tcpPort,
      mqttWsPort: wsPort,
      mqttTlsPort: 0,
      mqttWssPort: 0,
      pubsubCommandTopic: 'command',
      pubsubCommandSubscription: subscriptionName,
      pubsubCommandAckDeadlineSeconds: 20,
      pubsubCommandMaxMessages: 5,
      pubsubCommandMaxDeliveryAttempts: 3,
    });

    pubsub = new PubSub({
      projectId,
      apiEndpoint: emulatorHost,
    });

    moduleRef = await Test.createTestingModule({
      providers: [
        CommandDistributorService,
        PubsubClientService,
        PubsubCircuitBreakerService,
        MqttBrokerService,
        { provide: PUBSUB_CLIENT, useValue: pubsub },
        { provide: PUBSUB_CONFIG, useValue: createPubsubConfig(emulatorHost) },
        { provide: ConfigService, useValue: configService },
        { provide: DeviceService, useValue: createDeviceService() },
        { provide: DeviceActivityService, useValue: createDeviceActivityService() },
        {
          provide: MqttAuthService,
          useValue: {
            authenticateClient: jest.fn().mockResolvedValue({
              allow: true,
              superuser: false,
              reason: 'allowed',
            }),
          },
        },
        {
          provide: MqttAuthorizationService,
          useValue: {
            authorizeSubscription: jest.fn().mockResolvedValue({
              allow: true,
              qos: QoS.AtLeastOnce,
              reason: 'allowed',
            }),
            authorizePublish: jest.fn().mockResolvedValue({
              allow: true,
              qos: QoS.AtLeastOnce,
              reason: 'allowed',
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
          useValue: createConnectionRegistry(),
        },
      ],
    }).compile();

    broker = moduleRef.get(MqttBrokerService);
    distributor = moduleRef.get(CommandDistributorService);

    await broker.onModuleInit();
    await distributor.onModuleInit();

    await waitFor(() => {
      expect(broker.isRunning).toBe(true);
    }, 5000);
  });

  afterEach(async () => {
    if (mqttClients.length > 0) {
      await Promise.all(
        mqttClients.map(
          (client) =>
            new Promise<void>((resolve) => {
              client.end(true, undefined, () => resolve());
            }),
        ),
      );
      mqttClients = [];
    }

    const pubsubClient = moduleRef?.get(PubsubClientService);

    if (distributor) {
      await distributor.onModuleDestroy().catch(() => undefined);
    }

    if (broker) {
      await broker.onModuleDestroy().catch(() => undefined);
    }

    if (pubsubClient) {
      await pubsubClient.shutdown().catch(() => undefined);
    }

    if (moduleRef) {
      await moduleRef.close();
    }

    if (pubsub) {
      await pubsub.close();
      pubsub = undefined;
    }
  });

  it('forwards Pub/Sub commands to connected MQTT clients', async () => {
    if (!pubsub) {
      throw new Error('Pub/Sub client was not initialised');
    }

    const pubsubClient = pubsub;
    const configService = moduleRef.get<ConfigService>(ConfigService);
    const tcpPort = configService.get('mqttTcpPort') as number;

    const mqttClient = await connectTestClient(tcpPort, mqttClients);

    const commandTopic = `command/test-device`;
    await new Promise<void>((resolve, reject) => {
      mqttClient.subscribe(commandTopic, { qos: 1 }, (error) => {
        if (error) {
          reject(error);
        } else {
          resolve();
        }
      });
    });

    const received = new Promise<string>((resolve) => {
      mqttClient.once('message', (_topic, payload) => {
        resolve(payload.toString());
      });
    });

    const payload = JSON.stringify({ op: 'ping' });
    await pubsubClient.topic('command').publishMessage({
      data: Buffer.from(payload, 'utf8'),
      attributes: {
        deviceUsername: 'test-device',
        commandId: 'cmd-001',
        mqttQos: '1',
      },
    });

    await expect(received).resolves.toBe(payload);
  });
});