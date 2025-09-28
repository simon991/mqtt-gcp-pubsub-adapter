import { MqttMessageTransformerService, MqttMessageTransformationError } from './mqtt-message-transformer.service';
import { MQTT_TO_PUBSUB_TOPIC_MAP } from '@/modules/pubsub/constants/mqtt-pubsub-topics.constant';
import { MQTT_TOPICS } from '@/modules/mqtt/constants/mqtt-topics.constant';
import { Device } from '@/modules/device/entities/device.entity';

describe('MqttMessageTransformerService', () => {
  const transformer = new MqttMessageTransformerService();
  const timestamp = new Date('2025-01-01T00:00:00.000Z');

  const createDevice = (): Device => {
    return {
      id: 42,
      deviceName: 'alpha-device',
      username: 'alpha-device',
    } as unknown as Device;
  };

  it('transforms JSON payloads with device metadata', () => {
    const payload = { temperature: 22.7 };
    const result = transformer.transform({
      topic: MQTT_TOPICS.PUBLISH_ALLOWED.EVENT,
      payload: Buffer.from(JSON.stringify(payload)),
      username: 'alpha-device',
      clientId: 'alpha-device',
      device: createDevice(),
      qos: 1,
      retain: false,
      timestamp,
      deduplicationId: 'abc123',
    });

    expect(result.request.topic).toBe(MQTT_TO_PUBSUB_TOPIC_MAP[MQTT_TOPICS.PUBLISH_ALLOWED.EVENT]);
    expect(result.request.data).toMatchObject({
      schemaVersion: expect.any(String),
      receivedAt: timestamp.toISOString(),
      payload,
      mqtt: expect.objectContaining({
        topic: MQTT_TOPICS.PUBLISH_ALLOWED.EVENT,
        qos: 1,
        retain: false,
        deduplicationId: 'abc123',
      }),
      device: expect.objectContaining({
        username: 'alpha-device',
        name: 'alpha-device',
        id: 42,
      }),
    });
    expect(result.request.attributes).toMatchObject({
      deviceUsername: 'alpha-device',
      deviceId: '42',
      deviceName: 'alpha-device',
      payloadFormat: 'json',
      deduplicationId: 'abc123',
    });
    expect(result.isJsonPayload).toBe(true);
  });

  it('handles string payloads when JSON parsing fails', () => {
    const result = transformer.transform({
      topic: MQTT_TOPICS.PUBLISH_ALLOWED.TELEMETRY,
      payload: 'raw-text-payload',
      username: 'beta-device',
      timestamp,
      deduplicationId: 'raw456',
    });

    expect(result.request.topic).toBe(MQTT_TO_PUBSUB_TOPIC_MAP[MQTT_TOPICS.PUBLISH_ALLOWED.TELEMETRY]);
    expect(result.request.data).toMatchObject({
      payload: 'raw-text-payload',
    });
    expect(result.request.attributes).toMatchObject({
      payloadFormat: 'text',
      deduplicationId: 'raw456',
    });
    expect(result.isJsonPayload).toBe(false);
  });

  it('rejects unsupported MQTT topics', () => {
    let thrown: MqttMessageTransformationError | undefined;
    try {
      transformer.transform({
        topic: 'unknown-topic',
        payload: 'payload',
        username: 'device',
        timestamp,
        deduplicationId: 'dedup',
      });
    } catch (error) {
      thrown = error as MqttMessageTransformationError;
    }

  expect(thrown).toBeDefined();
  expect(thrown).toBeInstanceOf(MqttMessageTransformationError);
    expect(thrown?.code).toBe('UNKNOWN_TOPIC');
  });

  it('rejects payloads larger than 512 KiB', () => {
    const largeBuffer = Buffer.alloc(512 * 1024 + 1, 'a');
    let thrown: MqttMessageTransformationError | undefined;
    try {
      transformer.transform({
        topic: MQTT_TOPICS.PUBLISH_ALLOWED.EVENT,
        payload: largeBuffer,
        username: 'device',
        timestamp,
        deduplicationId: 'dedup',
      });
    } catch (error) {
      thrown = error as MqttMessageTransformationError;
    }

  expect(thrown).toBeDefined();
  expect(thrown).toBeInstanceOf(MqttMessageTransformationError);
    expect(thrown?.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('rejects payloads of unsupported types', () => {
    let thrown: MqttMessageTransformationError | undefined;
    try {
      transformer.transform({
        topic: MQTT_TOPICS.PUBLISH_ALLOWED.EVENT,
        // @ts-expect-error Testing invalid type
        payload: 1234,
        username: 'device',
        timestamp,
        deduplicationId: 'dedup',
      });
    } catch (error) {
      thrown = error as MqttMessageTransformationError;
    }

  expect(thrown).toBeDefined();
  expect(thrown).toBeInstanceOf(MqttMessageTransformationError);
    expect(thrown?.code).toBe('INVALID_PAYLOAD_TYPE');
  });
});
