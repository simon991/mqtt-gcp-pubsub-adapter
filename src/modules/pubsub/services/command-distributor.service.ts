import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Message } from '@google-cloud/pubsub';
import { QoS } from 'rmqtt-js';
import { ModuleRef } from '@nestjs/core';
import { AppConfig } from '@/config/configuration';
import { PubsubClientService } from './pubsub-client.service';
import { MqttBrokerService } from '@/modules/mqtt/services/mqtt-broker.service';
import { DeviceService } from '@/modules/device/services/device.service';
import { createCommandTopic } from '@/modules/mqtt/constants/mqtt-topics.constant';
import { ConnectionRegistryService } from '@/modules/mqtt/services/connection-registry.service';

interface CommandDistributionOptions {
  topic: string;
  subscription: string;
  ackDeadlineSeconds: number;
  maxMessages: number;
  maxDeliveryAttempts: number;
}

interface CommandEnvelope {
  commandId?: string;
  deviceUsername: string;
  deviceName: string;
  payload: Buffer;
  qos: QoS;
  retain: boolean;
  attributes: Record<string, string>;
  attempt: number;
}

const DEFAULT_QOS: QoS = QoS.AtLeastOnce;
const DEVICE_USERNAME_ATTR = 'deviceUsername';
const DEVICE_NAME_ATTR = 'deviceName';
const COMMAND_ID_ATTR = 'commandId';
const QOS_ATTR = 'mqttQos';
const RETAIN_ATTR = 'mqttRetain';

@Injectable()
export class CommandDistributorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CommandDistributorService.name);
  private readonly options: CommandDistributionOptions;
  private subscriptionName?: string;
  private mqttBroker?: MqttBrokerService;
  private deviceServiceRef?: DeviceService;
  private readonly apiPort: number;
  private readonly forwardTimeoutMs = 5000;

  constructor(
    private readonly pubsubClient: PubsubClientService,
    private readonly moduleRef: ModuleRef,
    private readonly connectionRegistry: ConnectionRegistryService,
    private readonly configService: ConfigService<AppConfig>,
  ) {
    this.options = this.resolveOptions();
    this.apiPort = this.configService.get('apiPort', { infer: true }) ?? 3000;
  }

  async onModuleInit(): Promise<void> {
    await this.start();
  }

  async onModuleDestroy(): Promise<void> {
    await this.stop();
  }

  private resolveOptions(): CommandDistributionOptions {
    const topic = this.configService.get('pubsubCommandTopic', { infer: true }) ?? 'command';
    const subscription = this.configService.get('pubsubCommandSubscription', { infer: true }) ?? 'mqtt-command-distributor';
    const ackDeadlineSeconds = Math.max(10, this.configService.get('pubsubCommandAckDeadlineSeconds', { infer: true }) ?? 30);
    const maxMessages = Math.max(1, this.configService.get('pubsubCommandMaxMessages', { infer: true }) ?? 10);
    const maxDeliveryAttempts = Math.max(1, this.configService.get('pubsubCommandMaxDeliveryAttempts', { infer: true }) ?? 5);

    return {
      topic,
      subscription,
      ackDeadlineSeconds,
      maxMessages,
      maxDeliveryAttempts,
    };
  }

  private async start(): Promise<void> {
    const { topic, subscription, ackDeadlineSeconds, maxMessages } = this.options;

    await this.pubsubClient.ensureTopic(topic, true);

    await this.pubsubClient.registerSubscriber(
      {
        name: subscription,
        topic,
        enableMessageOrdering: true,
        subscriptionOptions: {
          flowControl: {
            maxMessages,
          },
        },
        createOptions: {
          ackDeadlineSeconds,
          enableMessageOrdering: true,
        },
      },
      async (message) => this.handleMessage(message),
    );

    this.subscriptionName = subscription;
    this.logger.log(`Subscribed to Pub/Sub commands (${subscription}) forwarding to MQTT topic ${topic}`);
  }

  private async stop(): Promise<void> {
    if (this.subscriptionName) {
      await this.pubsubClient.removeSubscriber(this.subscriptionName);
      this.subscriptionName = undefined;
    }
  }

  private async handleMessage(message: Message): Promise<void> {
    const attempt = this.getDeliveryAttempt(message);

    if (attempt > this.options.maxDeliveryAttempts) {
      this.logger.warn(
        `Dropping command message ${this.describeMessage(message)} after ${attempt} attempts (max ${this.options.maxDeliveryAttempts})`,
      );
      return;
    }

    const envelope = await this.buildEnvelope(message, attempt);
    if (!envelope) {
      return;
    }

    try {
      await this.deliverCommand(envelope);
    } catch (error) {
      if (attempt >= this.options.maxDeliveryAttempts) {
        this.logger.error(
          `Dropping command ${envelope.commandId ?? 'unknown'} for ${envelope.deviceUsername} after ${attempt} attempts: ${(error as Error).message}`,
          (error as Error).stack,
        );
        return;
      }

      this.logger.warn(
        `Command delivery failed (attempt ${attempt}) for device ${envelope.deviceUsername}: ${(error as Error).message}`,
        (error as Error).stack,
      );
      throw error;
    }
  }

  private async buildEnvelope(message: Message, attempt: number): Promise<CommandEnvelope | null> {
    const attributes = message.attributes ?? {};
    const deviceUsername = this.normalize(attributes[DEVICE_USERNAME_ATTR] ?? attributes['username']);

    if (!deviceUsername) {
      this.logger.warn(`Skipping command ${this.describeMessage(message)} because ${DEVICE_USERNAME_ATTR} attribute was not provided`);
      return null;
    }

    const device = await this.getDeviceService().findByUsername(deviceUsername);
    if (!device) {
      this.logger.warn(`Command target device not found for username ${deviceUsername}; acknowledging message ${this.describeMessage(message)}`);
      return null;
    }

    if (!device.isActive) {
      this.logger.warn(`Command target device ${device.deviceName} is inactive; acknowledging message ${this.describeMessage(message)}`);
      return null;
    }

    const deviceName = this.normalize(attributes[DEVICE_NAME_ATTR]) ?? device.deviceName;
    const commandId = this.normalize(attributes[COMMAND_ID_ATTR]) ?? message.id;
    const qos = this.parseQos(attributes[QOS_ATTR]);
    const retain = this.parseRetain(attributes[RETAIN_ATTR]);
    const payload = message.data ? Buffer.from(message.data) : Buffer.alloc(0);

    return {
      commandId,
      deviceUsername,
      deviceName,
      payload,
      qos,
      retain,
      attributes,
      attempt,
    };
  }

  private async deliverCommand(envelope: CommandEnvelope): Promise<void> {
    let targetInstance = await this.connectionRegistry.resolveInstance(envelope.deviceUsername);

    if (!targetInstance && envelope.deviceName && envelope.deviceName !== envelope.deviceUsername) {
      targetInstance = await this.connectionRegistry.resolveInstance(envelope.deviceName);
    }

    if (!targetInstance) {
      this.logger.warn(
        `Skipping command ${envelope.commandId ?? 'unknown'} because device ${envelope.deviceUsername} is offline`,
      );
      return;
    }

    if (this.connectionRegistry.isLocalInstance(targetInstance)) {
      await this.publishLocally(envelope);
      return;
    }

    await this.forwardToRemoteInstance(targetInstance, envelope);
  }

  private async publishLocally(envelope: CommandEnvelope): Promise<void> {
    const broker = this.getMqttBroker();
    const topic = createCommandTopic(envelope.deviceName);

    if (!broker.isRunning) {
      throw new Error('MQTT broker is not running');
    }

    await broker.publishMessage(topic, envelope.payload, {
      qos: envelope.qos,
      retain: envelope.retain,
    });

    this.logger.debug(
      `Forwarded command ${envelope.commandId ?? 'unknown'} (attempt ${envelope.attempt}) to MQTT topic ${topic} for device ${envelope.deviceUsername}`,
    );
  }

  private async forwardToRemoteInstance(instanceIp: string, envelope: CommandEnvelope): Promise<void> {
  const url = `http://${instanceIp}:${this.apiPort}/api/v1/internal/command`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.forwardTimeoutMs);

    try {
      const body = {
        commandId: envelope.commandId,
        deviceUsername: envelope.deviceUsername,
        deviceName: envelope.deviceName,
        payloadBase64: envelope.payload.toString('base64'),
        qos: envelope.qos,
        retain: envelope.retain,
      };

      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(`Remote instance ${instanceIp} responded with status ${response.status}: ${message}`);
      }

      this.logger.debug(
        `Forwarded command ${envelope.commandId ?? 'unknown'} to remote instance ${instanceIp} for device ${envelope.deviceUsername}`,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to forward command ${envelope.commandId ?? 'unknown'} to instance ${instanceIp}: ${(error as Error).message}`,
        (error as Error).stack,
      );
      if ((error as Error).name === 'AbortError') {
        await this.connectionRegistry.removeClient(envelope.deviceUsername).catch(() => undefined);
        throw new Error(`Timed out forwarding command to instance ${instanceIp}`);
      }

      await this.connectionRegistry.removeClient(envelope.deviceUsername).catch(() => undefined);
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }

  private getMqttBroker(): MqttBrokerService {
    if (!this.mqttBroker) {
      this.mqttBroker = this.moduleRef.get(MqttBrokerService, { strict: false });
      if (!this.mqttBroker) {
        throw new Error('MQTT broker service is not available');
      }
    }

    return this.mqttBroker;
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

  private parseQos(input?: string): QoS {
    if (!input) {
      return DEFAULT_QOS;
    }

    const numeric = Number(input);
    if (!Number.isNaN(numeric) && [0, 1, 2].includes(numeric)) {
      return numeric as QoS;
    }

    const normalized = input.trim().toLowerCase();
    switch (normalized) {
      case '0':
      case 'atmostonce':
        return QoS.AtMostOnce;
      case '1':
      case 'atleastonce':
        return QoS.AtLeastOnce;
      case '2':
      case 'exactlyonce':
        return QoS.ExactlyOnce;
      default:
        return DEFAULT_QOS;
    }
  }

  private parseRetain(input?: string): boolean {
    if (!input) {
      return false;
    }

    const normalized = input.trim().toLowerCase();
    return normalized === 'true' || normalized === '1' || normalized === 'yes';
  }

  private getDeliveryAttempt(message: Message): number {
    return message.deliveryAttempt ?? 1;
  }

  private normalize(value?: string | null): string | undefined {
    if (!value) {
      return undefined;
    }

    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  private describeMessage(message: Message): string {
    const id = message.id ?? 'unknown';
    return `id=${id}`;
  }
}