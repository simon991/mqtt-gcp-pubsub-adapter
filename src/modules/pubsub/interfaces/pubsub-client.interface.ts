import {
  CreateSubscriptionOptions,
  Message,
  Subscription,
  SubscriptionOptions,
  Topic,
} from '@google-cloud/pubsub';

export interface PubsubPublishRequest {
  topic: string;
  data: Buffer | Record<string, unknown>;
  attributes?: Record<string, string>;
  orderingKey?: string;
  enableMessageOrdering?: boolean;
}

export interface PubsubSubscriptionRequest {
  name: string;
  topic: string;
  subscriptionOptions?: SubscriptionOptions;
  createOptions?: CreateSubscriptionOptions;
  autoCreate?: boolean;
  enableMessageOrdering?: boolean;
}

export type PubsubMessageHandler = (message: Message) => Promise<void>;

export interface PubsubClient {
  publish(request: PubsubPublishRequest): Promise<string>;
  ensureTopic(topicName: string, enableMessageOrdering?: boolean): Promise<Topic>;
  ensureSubscription(request: PubsubSubscriptionRequest): Promise<Subscription>;
  registerSubscriber(request: PubsubSubscriptionRequest, handler: PubsubMessageHandler): Promise<Subscription>;
  removeSubscriber(subscriptionName: string): Promise<void>;
  checkHealth(): Promise<void>;
  checkSubscriptionsHealth(subscriptionNames: string[], requireActiveHandler?: boolean): Promise<void>;
  shutdown(): Promise<void>;
}
