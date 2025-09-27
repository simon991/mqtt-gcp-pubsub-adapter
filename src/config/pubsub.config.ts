import { ConfigService } from '@nestjs/config';
import { AppConfig } from './configuration';

export interface CircuitBreakerOptions {
  failureThreshold: number;
  resetTimeoutMs: number;
}

export interface PubsubRetryOptions {
  maxRetries: number;
  requestTimeoutMs: number;
  backoffMs: number;
}

export interface PubsubHealthCheckOptions {
  timeoutMs: number;
}

export interface PubsubConfig {
  projectId: string;
  emulatorHost?: string;
  retry: PubsubRetryOptions;
  circuitBreaker: CircuitBreakerOptions;
  healthCheck: PubsubHealthCheckOptions;
}

const DEFAULT_BACKOFF_MS = 250;

export const createPubsubConfig = (configService: ConfigService<AppConfig>): PubsubConfig => ({
  projectId: configService.get('googleCloudProjectId', { infer: true })!,
  emulatorHost: configService.get('pubsubEmulatorHost', { infer: true }),
  retry: {
    maxRetries: configService.get('pubsubMaxRetries', { infer: true })!,
    requestTimeoutMs: configService.get('pubsubRequestTimeoutMs', { infer: true })!,
    backoffMs: DEFAULT_BACKOFF_MS,
  },
  circuitBreaker: {
    failureThreshold: configService.get('pubsubCircuitBreakerFailureThreshold', { infer: true })!,
    resetTimeoutMs: configService.get('pubsubCircuitBreakerResetTimeoutMs', { infer: true })!,
  },
  healthCheck: {
    timeoutMs: configService.get('pubsubHealthCheckTimeoutMs', { infer: true })!,
  },
});
