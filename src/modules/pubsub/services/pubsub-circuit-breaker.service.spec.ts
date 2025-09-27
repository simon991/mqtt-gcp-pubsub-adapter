import { ServiceUnavailableException } from '@nestjs/common';
import { PubsubCircuitBreakerService } from './pubsub-circuit-breaker.service';
import { PubsubConfig } from '@/config/pubsub.config';

describe('PubsubCircuitBreakerService', () => {
  const baseConfig: PubsubConfig = {
    projectId: 'test-project',
    retry: {
      maxRetries: 0,
      requestTimeoutMs: 100,
      backoffMs: 10,
    },
    circuitBreaker: {
      failureThreshold: 2,
      resetTimeoutMs: 20,
    },
    healthCheck: {
      timeoutMs: 100,
    },
  };

  it('allows operations while failures are below threshold', async () => {
    const breaker = new PubsubCircuitBreakerService(baseConfig);
    const result = await breaker.execute(async () => 'ok');
    expect(result).toBe('ok');
  });

  it('opens the circuit once threshold is reached', async () => {
    const breaker = new PubsubCircuitBreakerService(baseConfig);

    await expect(breaker.execute(async () => {
      throw new Error('fail');
    })).rejects.toThrow('fail');

    await expect(breaker.execute(async () => {
      throw new Error('fail');
    })).rejects.toThrow('fail');

    await expect(breaker.execute(async () => 'should-not-run')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('resets circuit after reset timeout elapses', async () => {
    const breaker = new PubsubCircuitBreakerService(baseConfig);

    await expect(breaker.execute(async () => {
      throw new Error('fail');
    })).rejects.toThrow('fail');

    await expect(breaker.execute(async () => {
      throw new Error('fail');
    })).rejects.toThrow('fail');

    await new Promise((resolve) => setTimeout(resolve, baseConfig.circuitBreaker.resetTimeoutMs + 5));

    await expect(breaker.execute(async () => 'recovered')).resolves.toBe('recovered');
  });
});
