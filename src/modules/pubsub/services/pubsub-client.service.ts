import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Message, PubSub, Subscription, Topic } from '@google-cloud/pubsub';
import { PUBSUB_CLIENT, PUBSUB_CONFIG } from '../constants/pubsub.constants';
import { PubsubClient, PubsubMessageHandler, PubsubPublishRequest, PubsubSubscriptionRequest } from '../interfaces/pubsub-client.interface';
import { PubsubCircuitBreakerService } from './pubsub-circuit-breaker.service';
import type { PubsubConfig } from '@/config/pubsub.config';

@Injectable()
export class PubsubClientService implements PubsubClient, OnModuleDestroy {
  private readonly logger = new Logger(PubsubClientService.name);
  private readonly topics = new Map<string, Topic>();
  private readonly subscriptions = new Map<string, Subscription>();
  private readonly subscriptionHandlers = new Map<string, (message: Message) => void>();
  private readonly subscriptionErrorHandlers = new Map<string, (error: Error) => void>();

  constructor(
    @Inject(PUBSUB_CLIENT) private readonly client: PubSub,
    @Inject(PUBSUB_CONFIG) private readonly config: PubsubConfig,
    private readonly circuitBreaker: PubsubCircuitBreakerService,
  ) {}

  async publish(request: PubsubPublishRequest): Promise<string> {
    const topic = await this.ensureTopic(request.topic, request.enableMessageOrdering);
    const data = Buffer.isBuffer(request.data)
      ? request.data
      : Buffer.from(JSON.stringify(request.data));

    return this.executeWithResilience(() => topic.publishMessage({
      data,
      attributes: request.attributes,
      orderingKey: request.orderingKey,
    }));
  }

  async ensureTopic(topicName: string, enableMessageOrdering = false): Promise<Topic> {
    if (this.topics.has(topicName)) {
      return this.topics.get(topicName)!;
    }

    const topic = this.client.topic(
      topicName,
      enableMessageOrdering ? { messageOrdering: true } : undefined,
    );
    const [exists] = await this.executeWithResilience<[boolean]>(() => topic.exists());

    if (!exists) {
      this.logger.log(`Creating Pub/Sub topic ${topicName}`);
      await this.executeWithResilience(async () => {
        await topic.create();
      });
    }

    this.topics.set(topicName, topic);
    return topic;
  }

  async ensureSubscription(request: PubsubSubscriptionRequest): Promise<Subscription> {
    if (this.subscriptions.has(request.name)) {
      return this.subscriptions.get(request.name)!;
    }

    const topic = await this.ensureTopic(request.topic, request.enableMessageOrdering);
    const subscription = topic.subscription(request.name, request.subscriptionOptions);
    const [exists] = await this.executeWithResilience<[boolean]>(() => subscription.exists());

    if (!exists && request.autoCreate !== false) {
      this.logger.log(`Creating Pub/Sub subscription ${request.name} for topic ${request.topic}`);
      await this.executeWithResilience(async () => {
        const createOptions =
          request.createOptions ??
          (request.enableMessageOrdering ? { enableMessageOrdering: true } : undefined);
        await topic.createSubscription(request.name, createOptions);
      });
    }

    this.subscriptions.set(request.name, subscription);
    return subscription;
  }

  async registerSubscriber(request: PubsubSubscriptionRequest, handler: PubsubMessageHandler): Promise<Subscription> {
    const subscription = await this.ensureSubscription(request);

    const wrappedHandler = async (message: Message) => {
      try {
        await handler(message);
        message.ack();
      } catch (error) {
        this.logger.error(
          `Pub/Sub handler error for ${subscription.name}: ${(error as Error).message}`,
          (error as Error).stack,
        );
        message.nack();
      }
    };

    const existingMessageHandler = this.subscriptionHandlers.get(subscription.name);
    if (existingMessageHandler) {
      subscription.removeListener('message', existingMessageHandler);
    }

    const errorListener = this.getOrCreateErrorHandler(subscription.name);

    subscription.on('message', wrappedHandler);
    subscription.on('error', errorListener);

    this.subscriptionHandlers.set(subscription.name, wrappedHandler);
    return subscription;
  }

  async removeSubscriber(subscriptionName: string): Promise<void> {
    const subscription = this.subscriptions.get(subscriptionName);
    if (!subscription) {
      return;
    }

    const handler = this.subscriptionHandlers.get(subscriptionName);
    if (handler) {
      subscription.removeListener('message', handler);
      this.subscriptionHandlers.delete(subscriptionName);
    }

    const errorHandler = this.subscriptionErrorHandlers.get(subscriptionName);
    if (errorHandler) {
      subscription.removeListener('error', errorHandler);
      this.subscriptionErrorHandlers.delete(subscriptionName);
    }

    this.subscriptions.delete(subscriptionName);

    try {
      await subscription.close();
    } catch (error) {
      this.logger.warn(
        `Failed to close Pub/Sub subscription ${subscriptionName}: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }

  async checkHealth(): Promise<void> {
    await this.executeWithResilience(async () => {
      await this.client.getTopics({ pageSize: 1 });
    });
  }

  async checkSubscriptionsHealth(subscriptionNames: string[], requireActiveHandler = true): Promise<void> {
    await Promise.all(
      subscriptionNames
        .filter((name) => !!name)
        .map(async (subscriptionName) => {
          const subscription =
            this.subscriptions.get(subscriptionName) ?? this.client.subscription(subscriptionName);

          const [exists] = await this.executeWithResilience<[boolean]>(() => subscription.exists());

          if (!exists) {
            throw new Error(`Pub/Sub subscription ${subscriptionName} does not exist`);
          }

          if (requireActiveHandler && !this.subscriptionHandlers.has(subscriptionName)) {
            throw new Error(`Pub/Sub subscription ${subscriptionName} is not registered locally`);
          }
        }),
    );
  }

  async shutdown(): Promise<void> {
    for (const [name, subscription] of this.subscriptions.entries()) {
      const handler = this.subscriptionHandlers.get(name);
      if (handler) {
        subscription.removeListener('message', handler);
      }

      const errorHandler = this.subscriptionErrorHandlers.get(name);
      if (errorHandler) {
        subscription.removeListener('error', errorHandler);
      }

      try {
        await subscription.close();
      } catch (error) {
        this.logger.warn(
          `Failed to close Pub/Sub subscription ${name} during shutdown: ${(error as Error).message}`,
          (error as Error).stack,
        );
      }
    }

    this.subscriptionHandlers.clear();
    this.subscriptionErrorHandlers.clear();
    this.subscriptions.clear();
    await this.client.close();
  }

  async onModuleDestroy(): Promise<void> {
    await this.shutdown();
  }

  private getOrCreateErrorHandler(subscriptionName: string) {
    let handler = this.subscriptionErrorHandlers.get(subscriptionName);
    if (!handler) {
      handler = (error: Error) => {
        this.logger.error(
          `Pub/Sub streaming error on ${subscriptionName}: ${error.message}`,
          error.stack,
        );
      };
      this.subscriptionErrorHandlers.set(subscriptionName, handler);
    }

    return handler;
  }

  private executeWithResilience<T>(operation: () => Promise<T>): Promise<T> {
    return this.circuitBreaker.execute(() => this.executeWithRetry(operation, 0));
  }

  private async executeWithRetry<T>(operation: () => Promise<T>, attempt: number): Promise<T> {
    try {
      return await this.withTimeout(operation(), this.config.retry.requestTimeoutMs);
    } catch (error) {
      if (attempt >= this.config.retry.maxRetries) {
        throw error;
      }

      const delayMs = this.config.retry.backoffMs * Math.pow(2, attempt);
      await this.delay(delayMs);
      return this.executeWithRetry(operation, attempt + 1);
    }
  }

  private async withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
    let timeoutHandle: NodeJS.Timeout;
    const timeoutPromise = new Promise<T>((_, reject) => {
      timeoutHandle = setTimeout(() => reject(new Error('Pub/Sub request timed out')), timeoutMs);
    });

    try {
      return await Promise.race([promise, timeoutPromise]);
    } finally {
      clearTimeout(timeoutHandle!);
    }
  }

  private async delay(ms: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, ms));
  }
}
