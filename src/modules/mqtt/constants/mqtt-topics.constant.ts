// MQTT topic patterns and constants
export const MQTT_TOPICS = {
  // Topics devices can publish to
  PUBLISH_ALLOWED: {
    EVENT: 'event',
    TELEMETRY: 'telemetry', 
    COMMAND_RESPONSE: 'command-response',
  },
  
  // Topic pattern devices can subscribe to (only their own device)
  COMMAND_PATTERN: 'command/{deviceName}',
  
  // System topics (denied for device publishing)
  SYSTEM_PREFIX: '$SYS',
} as const;

// Helper function to create command topic for specific device
export const createCommandTopic = (deviceName: string): string => 
  `command/${deviceName}`;

// Helper function to check if topic is allowed for publishing
export const isAllowedPublishTopic = (topic: string): boolean => {
  const allowedTopics = Object.values(MQTT_TOPICS.PUBLISH_ALLOWED) as string[];
  return allowedTopics.includes(topic);
};

// Helper function to check if device can subscribe to topic
export const canDeviceSubscribeToTopic = (deviceName: string, topicFilter: string): boolean => {
  const expectedCommandTopic = createCommandTopic(deviceName);
  return topicFilter === expectedCommandTopic;
};

// Helper function to check if topic is system topic
export const isSystemTopic = (topic: string): boolean => {
  return topic.startsWith(MQTT_TOPICS.SYSTEM_PREFIX);
};