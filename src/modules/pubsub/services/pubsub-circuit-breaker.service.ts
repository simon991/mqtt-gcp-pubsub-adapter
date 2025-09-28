import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import type { PubsubConfig } from '@/config/pubsub.config';
import { PUBSUB_CONFIG } from '../constants/pubsub.constants';

@Injectable()
export class PubsubCircuitBreakerService {
  private readonly logger = new Logger(PubsubCircuitBreakerService.name);
  private failureCount = 0;
  private circuitOpenedAt?: number;

  constructor(
    @Inject(PUBSUB_CONFIG) private readonly config: PubsubConfig,
  ) {}

  async execute<T>(operation: () => Promise<T>): Promise<T> {
    if (this.isCircuitOpen()) {
      throw new ServiceUnavailableException('Pub/Sub circuit breaker is open');
    }

    try {
      const result = await operation();
      this.reset();
      return result;
    } catch (error) {
      this.recordFailure(error as Error);
      throw error;
    }
  }

  private recordFailure(error: Error) {
    this.failureCount += 1;

    if (this.failureCount >= this.config.circuitBreaker.failureThreshold) {
      this.circuitOpenedAt = Date.now();
      this.logger.warn(
        `Pub/Sub circuit opened after ${this.failureCount} failures: ${error.message}`,
      );
    }
  }

  private reset() {
    this.failureCount = 0;
    this.circuitOpenedAt = undefined;
  }

  private isCircuitOpen(): boolean {
    if (!this.circuitOpenedAt) {
      return false;
    }

    const elapsed = Date.now() - this.circuitOpenedAt;
    if (elapsed >= this.config.circuitBreaker.resetTimeoutMs) {
      this.reset();
      return false;
    }

    return true;
  }
}
