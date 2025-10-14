import * as Joi from 'joi';

export interface AppConfig {
  // Application
  nodeEnv: string;
  apiPort: number;
  logLevel: string;

  // Cluster
  redisHost: string;
  redisPort: number;
  instanceIp: string;
  
  // Database
  databaseHost: string;
  databasePort: number;
  databaseName: string;
  databaseUsername: string;
  databasePassword: string;
  
  // MQTT
  mqttTcpPort: number;
  mqttWsPort: number;
  mqttTlsPort: number;
  mqttWssPort: number;

  // Caching
  deviceCacheTtlMs: number;
  mqttForwarderMaxConcurrency: number;
  mqttForwarderQueueCapacity: number;
  mqttForwarderDedupTtlMs: number;
  mqttForwarderMaxAttempts: number;
  mqttForwarderRetryBackoffMs: number;
  
  // Pub/Sub
  googleCloudProjectId: string;
  pubsubEmulatorHost?: string;
  pubsubRequestTimeoutMs: number;
  pubsubMaxRetries: number;
  pubsubCircuitBreakerFailureThreshold: number;
  pubsubCircuitBreakerResetTimeoutMs: number;
  pubsubHealthCheckTimeoutMs: number;
  pubsubCommandTopic: string;
  pubsubCommandSubscription: string;
  pubsubCommandAckDeadlineSeconds: number;
  pubsubCommandMaxMessages: number;
  pubsubCommandMaxDeliveryAttempts: number;
}

export const configuration = (): AppConfig => ({
  // Application
  nodeEnv: process.env.NODE_ENV || 'development',
  apiPort: parseInt(process.env.API_PORT || '3000', 10),
  logLevel: process.env.LOG_LEVEL || 'info',

  // Cluster
  redisHost: process.env.REDIS_HOST || 'localhost',
  redisPort: parseInt(process.env.REDIS_PORT || '6379', 10),
  instanceIp: process.env.INSTANCE_IP || '127.0.0.1',
  
  // Database
  databaseHost: process.env.DATABASE_HOST || 'localhost',
  databasePort: parseInt(process.env.DATABASE_PORT || '5432', 10),
  databaseName: process.env.DATABASE_NAME || 'cloudlink_mqtt_gateway',
  databaseUsername: process.env.DATABASE_USERNAME || 'postgres',
  databasePassword: process.env.DATABASE_PASSWORD || 'password',
  
  // MQTT
  mqttTcpPort: parseInt(process.env.MQTT_TCP_PORT || '1883', 10),
  mqttWsPort: parseInt(process.env.MQTT_WS_PORT || '8080', 10),
  mqttTlsPort: parseInt(process.env.MQTT_TLS_PORT || '8883', 10),
  mqttWssPort: parseInt(process.env.MQTT_WSS_PORT || '8443', 10),

  // Caching
  deviceCacheTtlMs: parseInt(process.env.DEVICE_CACHE_TTL_MS || '5000', 10),
  mqttForwarderMaxConcurrency: parseInt(process.env.MQTT_FORWARDER_MAX_CONCURRENCY || '4', 10),
  mqttForwarderQueueCapacity: parseInt(process.env.MQTT_FORWARDER_QUEUE_CAPACITY || '500', 10),
  mqttForwarderDedupTtlMs: parseInt(process.env.MQTT_FORWARDER_DEDUP_TTL_MS || '60000', 10),
  mqttForwarderMaxAttempts: parseInt(process.env.MQTT_FORWARDER_MAX_ATTEMPTS || '4', 10),
  mqttForwarderRetryBackoffMs: parseInt(process.env.MQTT_FORWARDER_RETRY_BACKOFF_MS || '100', 10),
  
  // Pub/Sub
  googleCloudProjectId: process.env.GOOGLE_CLOUD_PROJECT_ID || 'cloudlink-mqtt-gateway-dev',
  pubsubEmulatorHost: process.env.PUBSUB_EMULATOR_HOST,
  pubsubRequestTimeoutMs: parseInt(process.env.PUBSUB_REQUEST_TIMEOUT_MS || '10000', 10),
  pubsubMaxRetries: parseInt(process.env.PUBSUB_MAX_RETRIES || '3', 10),
  pubsubCircuitBreakerFailureThreshold: parseInt(process.env.PUBSUB_CIRCUIT_BREAKER_FAILURE_THRESHOLD || '5', 10),
  pubsubCircuitBreakerResetTimeoutMs: parseInt(process.env.PUBSUB_CIRCUIT_BREAKER_RESET_TIMEOUT_MS || '30000', 10),
  pubsubHealthCheckTimeoutMs: parseInt(process.env.PUBSUB_HEALTHCHECK_TIMEOUT_MS || '5000', 10),
  pubsubCommandTopic: process.env.PUBSUB_COMMAND_TOPIC || 'command',
  pubsubCommandSubscription: process.env.PUBSUB_COMMAND_SUBSCRIPTION || 'mqtt-command-distributor',
  pubsubCommandAckDeadlineSeconds: parseInt(process.env.PUBSUB_COMMAND_ACK_DEADLINE_SECONDS || '30', 10),
  pubsubCommandMaxMessages: parseInt(process.env.PUBSUB_COMMAND_MAX_MESSAGES || '10', 10),
  pubsubCommandMaxDeliveryAttempts: parseInt(process.env.PUBSUB_COMMAND_MAX_DELIVERY_ATTEMPTS || '5', 10),
});

export const validationSchema = Joi.object({
  // Application
  NODE_ENV: Joi.string().valid('development', 'production', 'test').default('development'),
  API_PORT: Joi.number().port().default(3000),
  LOG_LEVEL: Joi.string().valid('error', 'warn', 'info', 'debug').default('info'),

  // Cluster
  REDIS_HOST: Joi.string().min(1).default('localhost'),
  REDIS_PORT: Joi.number().port().default(6379),
  INSTANCE_IP: Joi.string().min(1).default('127.0.0.1'),
  
  // Database
  DATABASE_HOST: Joi.string().required(),
  DATABASE_PORT: Joi.number().port().default(5432),
  DATABASE_NAME: Joi.string().required(),
  DATABASE_USERNAME: Joi.string().required(),
  DATABASE_PASSWORD: Joi.string().required(),
  
  // MQTT
  MQTT_TCP_PORT: Joi.number().port().default(1883),
  MQTT_WS_PORT: Joi.number().port().default(8080),
  MQTT_TLS_PORT: Joi.number().port().default(8883),
  MQTT_WSS_PORT: Joi.number().port().default(8443),

  // Caching
  DEVICE_CACHE_TTL_MS: Joi.number().integer().min(0).default(5000),
  MQTT_FORWARDER_MAX_CONCURRENCY: Joi.number().integer().min(1).default(4),
  MQTT_FORWARDER_QUEUE_CAPACITY: Joi.number().integer().min(1).default(500),
  MQTT_FORWARDER_DEDUP_TTL_MS: Joi.number().integer().min(0).default(60000),
  MQTT_FORWARDER_MAX_ATTEMPTS: Joi.number().integer().min(1).default(4),
  MQTT_FORWARDER_RETRY_BACKOFF_MS: Joi.number().integer().min(0).default(100),
  
  // Pub/Sub
  GOOGLE_CLOUD_PROJECT_ID: Joi.string().required(),
  PUBSUB_EMULATOR_HOST: Joi.string().optional(),
  PUBSUB_REQUEST_TIMEOUT_MS: Joi.number().integer().positive().default(10000),
  PUBSUB_MAX_RETRIES: Joi.number().integer().min(0).default(3),
  PUBSUB_CIRCUIT_BREAKER_FAILURE_THRESHOLD: Joi.number().integer().min(1).default(5),
  PUBSUB_CIRCUIT_BREAKER_RESET_TIMEOUT_MS: Joi.number().integer().positive().default(30000),
  PUBSUB_HEALTHCHECK_TIMEOUT_MS: Joi.number().integer().positive().default(5000),
  PUBSUB_COMMAND_TOPIC: Joi.string().default('command'),
  PUBSUB_COMMAND_SUBSCRIPTION: Joi.string().default('mqtt-command-distributor'),
  PUBSUB_COMMAND_ACK_DEADLINE_SECONDS: Joi.number().integer().min(10).default(30),
  PUBSUB_COMMAND_MAX_MESSAGES: Joi.number().integer().min(1).default(10),
  PUBSUB_COMMAND_MAX_DELIVERY_ATTEMPTS: Joi.number().integer().min(1).default(5),
});