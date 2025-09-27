import { Injectable, Logger } from '@nestjs/common';
import { DeviceService } from '../../device/services/device.service';
import { DeviceActivityService } from '../../device/services/device-activity.service';
import {
  MQTT_TOPICS,
  createCommandTopic,
  isAllowedPublishTopic,
  canDeviceSubscribeToTopic,
  isSystemTopic,
} from '../constants/mqtt-topics.constant';
import type {
  SessionInfo,
  SubscriptionInfo,
  SubscribeAuthorizeResult,
  MqttMessage,
  PublishAuthorizeResult,
} from 'rmqtt-js';

@Injectable()
export class MqttAuthorizationService {
  private readonly logger = new Logger(MqttAuthorizationService.name);

  constructor(
    private readonly deviceService: DeviceService,
    private readonly deviceActivityService: DeviceActivityService,
  ) {}

  /**
   * Authorize client subscription to MQTT topics
   * Devices can only subscribe to their own command topic: command/{deviceName}
   */
  async authorizeSubscription(
    session: SessionInfo | null,
    subscription: SubscriptionInfo,
  ): Promise<SubscribeAuthorizeResult> {
    const username = session?.username;
    const { topicFilter, qos } = subscription;

    this.logger.debug(
      `Subscription request: username=${username}, topicFilter=${topicFilter}, qos=${qos}`,
    );

    if (!username) {
      this.logger.warn('Subscription denied - no username in session');
      return {
        allow: false,
        reason: 'Authentication required',
      };
    }

    try {
      // Get device information to validate device name
      const device = await this.deviceService.findByUsername(username);
      if (!device || !device.isActive) {
        this.logger.warn(`Subscription denied - device not found or inactive: username=${username}`);
        return {
          allow: false,
          reason: 'Device not found or inactive',
        };
      }

      const expectedCommandTopic = createCommandTopic(device.deviceName);
      const allowedSystemTopics = Object.values(MQTT_TOPICS.SUBSCRIBE_ALLOWED) as string[];

      // Check if device can subscribe to this topic
      if (canDeviceSubscribeToTopic(device.deviceName, topicFilter)) {
        const isCommandTopic = topicFilter === expectedCommandTopic;
        const reason = isCommandTopic
          ? 'Authorized for device command topic'
          : 'Authorized for system topic';

        this.logger.log(
          `Subscription authorized: username=${username}, deviceName=${device.deviceName}, topicFilter=${topicFilter}`,
        );
        await this.deviceActivityService.recordSubscription(device, topicFilter);
        return {
          allow: true,
          qos: Math.min(qos, 1), // Cap QoS at 1 for performance
          reason,
        };
      } else {
        this.logger.warn(
          `Subscription denied - unauthorized topic: username=${username}, deviceName=${device.deviceName}, topicFilter=${topicFilter}`,
        );
        return {
          allow: false,
          reason: `Access denied. Only allowed to subscribe to: ${expectedCommandTopic} or ${allowedSystemTopics.join(', ')}`,
        };
      }
    } catch (error) {
      this.logger.error(`Subscription authorization error: username=${username}`, error);
      return {
        allow: false,
        reason: 'Authorization service error',
      };
    }
  }

  /**
   * Authorize client publishing to MQTT topics
   * Devices can only publish to: event, telemetry, command-response
   */
  async authorizePublish(
    session: SessionInfo | null,
    message: MqttMessage,
  ): Promise<PublishAuthorizeResult> {
    const username = session?.username;
    const { topic, qos } = message;

    this.logger.debug(
      `Publish request: username=${username}, topic=${topic}, qos=${qos}`,
    );

    if (!username) {
      this.logger.warn('Publish denied - no username in session');
      return {
        allow: false,
        reason: 'Authentication required',
      };
    }

    // Deny system topics
    if (isSystemTopic(topic)) {
      this.logger.warn(`Publish denied - system topic: username=${username}, topic=${topic}`);
      return {
        allow: false,
        reason: 'System topics are not allowed',
      };
    }

    try {
      // Verify device exists and is active
      const device = await this.deviceService.findByUsername(username);
      if (!device || !device.isActive) {
        this.logger.warn(`Publish denied - device not found or inactive: username=${username}`);
        return {
          allow: false,
          reason: 'Device not found or inactive',
        };
      }

      // Check if topic is allowed for publishing
      if (isAllowedPublishTopic(topic)) {
        this.logger.log(
          `Publish authorized: username=${username}, deviceName=${device.deviceName}, topic=${topic}`,
        );
        await this.deviceActivityService.recordPublish(
          device,
          topic,
          message.payload?.toString(),
        );
        return {
          allow: true,
          qos: Math.min(qos, 1), // Cap QoS at 1 for performance
          reason: 'Authorized topic for device publishing',
        };
      } else {
        this.logger.warn(
          `Publish denied - unauthorized topic: username=${username}, deviceName=${device.deviceName}, topic=${topic}`,
        );
        return {
          allow: false,
          reason: 'Access denied. Only allowed to publish to: event, telemetry, command-response',
        };
      }
    } catch (error) {
      this.logger.error(`Publish authorization error: username=${username}`, error);
      return {
        allow: false,
        reason: 'Authorization service error',
      };
    }
  }
}