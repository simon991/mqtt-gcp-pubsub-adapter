import { Injectable } from '@nestjs/common';
import { Device } from '@/modules/device/entities/device.entity';
import { PubsubPublishRequest } from '@/modules/pubsub/interfaces/pubsub-client.interface';
import {
  MQTT_PUBSUB_SCHEMA_VERSION,
  MQTT_PUBSUB_SOURCE,
  MQTT_TO_PUBSUB_TOPIC_MAP,
} from '@/modules/pubsub/constants/mqtt-pubsub-topics.constant';
import { MQTT_TOPICS } from '@/modules/mqtt/constants/mqtt-topics.constant';

const MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KiB upper limit per message

export type MqttPublishTopic = (typeof MQTT_TOPICS.PUBLISH_ALLOWED)[keyof typeof MQTT_TOPICS.PUBLISH_ALLOWED];

export interface TransformMessageInput {
  topic: string;
  payload: Buffer | string;
  username: string;
  clientId?: string | null;
  device?: Device | null;
  qos?: number;
  retain?: boolean;
  packetId?: number;
  timestamp: Date;
  deduplicationId: string;
}

export interface TransformMessageResult {
  request: PubsubPublishRequest;
  payloadBytes: number;
  isJsonPayload: boolean;
}

export class MqttMessageTransformationError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'UNKNOWN_TOPIC'
      | 'PAYLOAD_TOO_LARGE'
      | 'INVALID_PAYLOAD_TYPE'
      | 'USERNAME_REQUIRED'
      | 'TIMESTAMP_REQUIRED',
  ) {
    super(message);
    this.name = 'MqttMessageTransformationError';
  }
}

@Injectable()
export class MqttMessageTransformerService {
  transform(input: TransformMessageInput): TransformMessageResult {
    this.validateInput(input);

    const targetTopic = MQTT_TO_PUBSUB_TOPIC_MAP[input.topic];
    if (!targetTopic) {
      throw new MqttMessageTransformationError(
        `Unsupported MQTT topic: ${input.topic}`,
        'UNKNOWN_TOPIC',
      );
    }

    const payloadBuffer = this.ensureBuffer(input.payload);
    const payloadBytes = payloadBuffer.byteLength;

    if (payloadBytes > MAX_PAYLOAD_BYTES) {
      throw new MqttMessageTransformationError(
        `Payload exceeds ${MAX_PAYLOAD_BYTES} bytes`,
        'PAYLOAD_TOO_LARGE',
      );
    }

    const { payload, isJsonPayload } = this.parsePayload(payloadBuffer);

    const request: PubsubPublishRequest = {
      topic: targetTopic,
      data: {
        schemaVersion: MQTT_PUBSUB_SCHEMA_VERSION,
        receivedAt: input.timestamp.toISOString(),
        payload,
        payloadBytes,
        mqtt: this.buildMqttMetadata(input),
        device: this.buildDeviceMetadata(input),
      },
      attributes: this.buildAttributes(input, isJsonPayload),
      orderingKey: this.resolveOrderingKey(input),
      enableMessageOrdering: true,
    };

    return {
      request,
      payloadBytes,
      isJsonPayload,
    };
  }

  private validateInput(input: TransformMessageInput): void {
    if (!input.username) {
      throw new MqttMessageTransformationError('Device username is required', 'USERNAME_REQUIRED');
    }

    if (!input.timestamp) {
      throw new MqttMessageTransformationError('Timestamp is required', 'TIMESTAMP_REQUIRED');
    }

    if (!Object.values(MQTT_TOPICS.PUBLISH_ALLOWED).includes(input.topic as MqttPublishTopic)) {
      throw new MqttMessageTransformationError(
        `Topic ${input.topic} is not allowed for forwarding`,
        'UNKNOWN_TOPIC',
      );
    }
  }

  private ensureBuffer(payload: Buffer | string): Buffer {
    if (Buffer.isBuffer(payload)) {
      return payload;
    }

    if (typeof payload === 'string') {
      return Buffer.from(payload, 'utf8');
    }

    throw new MqttMessageTransformationError(
      `Unsupported payload type: ${typeof payload}`,
      'INVALID_PAYLOAD_TYPE',
    );
  }

  private parsePayload(payloadBuffer: Buffer): { payload: unknown; isJsonPayload: boolean } {
    if (payloadBuffer.byteLength === 0) {
      return { payload: null, isJsonPayload: true };
    }

    const payloadText = payloadBuffer.toString('utf8');
    const trimmed = payloadText.trim();

    if (trimmed.length === 0) {
      return { payload: null, isJsonPayload: true };
    }

    if (this.looksLikeJson(trimmed)) {
      try {
        return { payload: JSON.parse(trimmed), isJsonPayload: true };
      } catch {
        // Fall through to treat as string if JSON parsing fails
      }
    }

    return { payload: payloadText, isJsonPayload: false };
  }

  private looksLikeJson(payload: string): boolean {
    const firstChar = payload[0];
    const lastChar = payload[payload.length - 1];
    return (
      (firstChar === '{' && lastChar === '}') ||
      (firstChar === '[' && lastChar === ']')
    );
  }

  private buildMqttMetadata(input: TransformMessageInput) {
    return {
      topic: input.topic,
      qos: input.qos ?? 0,
      retain: input.retain ?? false,
      packetId: input.packetId ?? null,
      deduplicationId: input.deduplicationId,
    };
  }

  private buildDeviceMetadata(input: TransformMessageInput) {
    const device = input.device;
    return {
      username: input.username,
      clientId: input.clientId ?? null,
      id: device?.id ?? null,
      name: device?.deviceName ?? null,
    };
  }

  private buildAttributes(input: TransformMessageInput, isJsonPayload: boolean): Record<string, string> {
    const attributes: Record<string, string | undefined> = {
      source: MQTT_PUBSUB_SOURCE,
      schemaVersion: MQTT_PUBSUB_SCHEMA_VERSION,
      mqttTopic: input.topic,
      deviceUsername: input.username,
      deviceId: input.device?.id ? String(input.device.id) : undefined,
      deviceName: input.device?.deviceName,
      payloadFormat: isJsonPayload ? 'json' : 'text',
      deduplicationId: input.deduplicationId,
    };

    return Object.entries(attributes).reduce<Record<string, string>>((acc, [key, value]) => {
      if (value !== undefined && value !== null) {
        acc[key] = value;
      }
      return acc;
    }, {});
  }

  private resolveOrderingKey(input: TransformMessageInput): string | undefined {
    if (input.device?.deviceName) {
      return input.device.deviceName;
    }

    return input.username || undefined;
  }
}
