import { MQTT_TOPICS } from '@/modules/mqtt/constants/mqtt-topics.constant';

export const MQTT_TO_PUBSUB_TOPIC_MAP: Record<string, string> = {
  [MQTT_TOPICS.PUBLISH_ALLOWED.EVENT]: 'mqtt-events',
  [MQTT_TOPICS.PUBLISH_ALLOWED.TELEMETRY]: 'mqtt-telemetry',
  [MQTT_TOPICS.PUBLISH_ALLOWED.COMMAND_RESPONSE]: 'mqtt-command-responses',
};

export const MQTT_PUBSUB_SCHEMA_VERSION = '1.0.0';
export const MQTT_PUBSUB_SOURCE = 'cloudlink-mqtt-gateway';
