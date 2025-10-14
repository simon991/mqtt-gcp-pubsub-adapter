import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MqttServer, QoS } from 'rmqtt-js';
import type { ServerConfig } from 'rmqtt-js';
import { MqttAuthService } from './mqtt-auth.service';
import { MqttAuthorizationService } from './mqtt-authorization.service';
import { DeviceActivityService } from '../../device/services/device-activity.service';
import { mqttConfig } from '../../../config/mqtt.config';
import { MqttMessageForwarderService } from './mqtt-message-forwarder.service';
import { ConnectionRegistryService } from './connection-registry.service';

@Injectable()
export class MqttBrokerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttBrokerService.name);
  private readonly mqttServer: MqttServer;
  private readonly config: ReturnType<typeof mqttConfig>;

  constructor(
    private readonly configService: ConfigService,
    private readonly authService: MqttAuthService,
    private readonly authorizationService: MqttAuthorizationService,
    private readonly deviceActivityService: DeviceActivityService,
    private readonly messageForwarder: MqttMessageForwarderService,
    private readonly connectionRegistry: ConnectionRegistryService,
  ) {
    this.config = mqttConfig(this.configService);
    this.mqttServer = new MqttServer();
    this.setupHooks();
  }

  async onModuleInit(): Promise<void> {
    await this.startBroker();
  }

  async onModuleDestroy(): Promise<void> {
    await this.connectionRegistry.cleanupLocalConnections();
    await this.stopBroker();
  }

  private setupHooks(): void {
    this.logger.log('Setting up MQTT broker hooks');

    this.mqttServer.setHooks({
      // Authentication hook
      onClientAuthenticate: (authRequest) => {
        return this.authService.authenticateClient(authRequest);
      },

      // Subscription authorization hook
      onClientSubscribeAuthorize: (session, subscription) => {
        return this.authorizationService.authorizeSubscription(session, subscription);
      },

      // Publish authorization hook
      onClientPublishAuthorize: (session, message) => {
        return this.authorizationService.authorizePublish(session, message);
      },

      // Connection lifecycle hooks for logging
      onClientConnect: (info) => {
        this.logger.log(`Client connecting: ${info.clientId} from ${info.remoteAddr}`);
      },

      onClientConnected: (session) => {
        this.logger.log(`Client connected: ${session.clientId} (username: ${session.username})`);
        void this.safeRegisterConnection(session.clientId ?? session.username ?? undefined);
        void this.handleConnectionEstablished(session.username ?? undefined, session.remoteAddr ?? undefined);
      },

      onClientDisconnected: (session, info) => {
        this.logger.log(
          `Client disconnected: ${session.clientId} (username: ${session.username}, reason: ${info?.reason || 'unknown'})`,
        );
        void this.safeRemoveConnection(session.clientId ?? session.username ?? undefined);
        void this.handleDisconnection(session.username ?? undefined, session.remoteAddr ?? undefined, info?.reason);
      },

      // Subscription lifecycle hooks for logging
      onClientSubscribe: (session, subscription) => {
        this.logger.log(
          `Client subscribed: ${session?.clientId} to ${subscription.topicFilter} (QoS ${subscription.qos})`,
        );
        void this.handleSubscribe(session?.username, subscription.topicFilter);
      },

      onClientUnsubscribe: (session, unsubscription) => {
        this.logger.log(
          `Client unsubscribed: ${session?.clientId} from ${unsubscription.topicFilter}`,
        );
        void this.handleUnsubscribe(session?.username, unsubscription.topicFilter);
      },

      // Message lifecycle hooks for logging
      onMessagePublish: (session, from, message) => {
        this.logger.debug(
          `Message published: topic=${message.topic}, from=${from.type} (${from.clientId}), size=${message.payload.length}b`,
        );
        if (from.type === 'client') {
          const packetId = (message as { packetId?: number }).packetId;
          this.messageForwarder.forwardMessage({
            username: session?.username ?? from.username ?? undefined,
            clientId: session?.clientId ?? from.clientId,
            topic: message.topic,
            payload: message.payload,
            qos: message.qos,
            retain: message.retain,
            packetId,
            timestamp: new Date(),
          });
        }
        void this.handlePublish(session?.username ?? from.username, message.topic, message.payload);
      },

      onMessageDelivered: (session, from, message) => {
        this.logger.debug(
          `Message delivered: topic=${message.topic} to ${session?.clientId}`,
        );
      },

      onMessageDropped: (session, from, message, info) => {
        this.logger.warn(
          `Message dropped: topic=${message.topic}, reason=${info?.reason || 'unknown'}`,
        );
      },
    });
  }

  private async startBroker(): Promise<void> {
    try {
      const serverConfig = this.createServerConfig();
      
      this.logger.log('Starting MQTT broker...');
      this.logger.log(`Configuration: TCP=${this.config.tcpPort}, WS=${this.config.wsPort}`);
      
      await this.mqttServer.start(serverConfig);
      
      this.logger.log('✅ MQTT broker started successfully');
      this.logger.log(`📡 TCP listener: localhost:${this.config.tcpPort}`);
      this.logger.log(`🌐 WebSocket listener: localhost:${this.config.wsPort}`);
      this.logger.log('🔒 Authentication: Required (database-backed)');
      
    } catch (error) {
      this.logger.error('❌ Failed to start MQTT broker', error);
      throw error;
    }
  }

  private async stopBroker(): Promise<void> {
    try {
      if (this.mqttServer.running) {
        this.logger.log('Stopping MQTT broker...');
        await this.mqttServer.stop();
        this.mqttServer.close();
        this.logger.log('✅ MQTT broker stopped successfully');
      }
    } catch (error) {
      this.logger.error('❌ Error stopping MQTT broker', error);
      throw error;
    }
  }

  private createServerConfig(): ServerConfig {
    return {
      listeners: [
        {
          name: 'tcp',
          address: '0.0.0.0',
          port: this.config.tcpPort,
          protocol: 'tcp',
          allowAnonymous: this.config.allowAnonymous,
        },
        {
          name: 'ws',
          address: '0.0.0.0',
          port: this.config.wsPort,
          protocol: 'ws',
          allowAnonymous: this.config.allowAnonymous,
        },
        // TODO: Add TLS/WSS listeners when certificates are configured
        // {
        //   name: 'tls',
        //   address: '0.0.0.0',
        //   port: this.config.tlsPort,
        //   protocol: 'tls',
        //   allowAnonymous: this.config.allowAnonymous,
        //   tlsCert: this.config.tlsCert,
        //   tlsKey: this.config.tlsKey,
        // },
      ],
    };
  }

  /**
   * Publish a message to MQTT topic from the server
   */
  async publishMessage(
    topic: string,
    payload: string | Buffer,
    options: { qos?: QoS; retain?: boolean } = {},
  ): Promise<void> {
    if (!this.mqttServer.running) {
      throw new Error('MQTT broker is not running');
    }

    const { qos = QoS.AtMostOnce, retain = false } = options;

    try {
      await this.mqttServer.publish(topic, payload, { qos, retain });
      this.logger.debug(`Server published message: topic=${topic}, qos=${qos}, retain=${retain}`);
    } catch (error) {
      this.logger.error(`Failed to publish message to topic ${topic}`, error);
      throw error;
    }
  }

  /**
   * Check if broker is running
   */
  get isRunning(): boolean {
    return this.mqttServer.running;
  }

  /**
   * Get broker statistics (if needed for health checks)
   */
  getStatus(): { running: boolean; config: ReturnType<typeof mqttConfig> } {
    return {
      running: this.mqttServer.running,
      config: this.config,
    };
  }

  private async handleConnectionEstablished(username?: string | null, remoteAddr?: string): Promise<void> {
    const device = await this.resolveDevice(username);
    if (device) {
      await this.deviceActivityService.recordConnection(device, remoteAddr);
    }
  }

  private async handleDisconnection(username?: string | null, remoteAddr?: string, reason?: string): Promise<void> {
    const device = await this.resolveDevice(username);
    await this.deviceActivityService.recordDisconnection(device ?? null, remoteAddr, reason);
  }

  private async handleSubscribe(username: string | null | undefined, topicFilter: string): Promise<void> {
    const device = await this.resolveDevice(username);
    if (device) {
      await this.deviceActivityService.recordSubscription(device, topicFilter);
    }
  }

  private async handleUnsubscribe(username: string | null | undefined, topicFilter: string): Promise<void> {
    const device = await this.resolveDevice(username);
    if (device) {
      await this.deviceActivityService.recordUnsubscribe(device, topicFilter);
    }
  }

  private async handlePublish(username: string | null | undefined, topic: string, payload: Buffer | string): Promise<void> {
    const device = await this.resolveDevice(username);
    if (device) {
      const payloadString = typeof payload === 'string' ? payload : payload.toString();
      await this.deviceActivityService.recordPublish(device, topic, payloadString);
    }
  }

  private async safeRegisterConnection(clientId?: string | null): Promise<void> {
    try {
      await this.connectionRegistry.registerClient(clientId ?? null);
    } catch (error) {
      this.logger.error(
        `Failed to register connection for client ${clientId ?? 'unknown'}: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }

  private async safeRemoveConnection(clientId?: string | null): Promise<void> {
    try {
      await this.connectionRegistry.removeClient(clientId ?? null);
    } catch (error) {
      this.logger.error(
        `Failed to remove connection for client ${clientId ?? 'unknown'}: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }

  private async resolveDevice(username?: string | null) {
    if (!username) {
      return null;
    }

    return this.deviceActivityService.resolveDeviceByUsername(username);
  }
}