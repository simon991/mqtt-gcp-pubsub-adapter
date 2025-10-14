import { PubsubHealthIndicator } from './pubsub.health.indicator';
import { PubsubClientService } from '../services/pubsub-client.service';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '@/config/configuration';

describe('PubsubHealthIndicator', () => {
  it('reports healthy when client check passes', async () => {
    const client = {
      checkHealth: jest.fn().mockResolvedValue(undefined),
      checkSubscriptionsHealth: jest.fn().mockResolvedValue(undefined),
    } as unknown as PubsubClientService;
    const config = {
      get: jest.fn().mockReturnValue('projects/test/subscriptions/command'),
    } as unknown as ConfigService<AppConfig>;
    const indicator = new PubsubHealthIndicator(client, config);

    const result = await indicator.isHealthy('pubsub');

    expect(client.checkHealth).toHaveBeenCalled();
    expect(client.checkSubscriptionsHealth).toHaveBeenCalledWith([
      'projects/test/subscriptions/command',
    ]);
    expect(result.pubsub.status).toBe('up');
  });

  it('reports unhealthy when client throws', async () => {
    const client = {
      checkHealth: jest.fn().mockRejectedValue(new Error('unavailable')),
      checkSubscriptionsHealth: jest.fn(),
    } as unknown as PubsubClientService;
    const config = {
      get: jest.fn().mockReturnValue('projects/test/subscriptions/command'),
    } as unknown as ConfigService<AppConfig>;
    const indicator = new PubsubHealthIndicator(client, config);

    const result = await indicator.isHealthy('pubsub');

    expect(result.pubsub.status).toBe('down');
    expect(result.pubsub.message).toContain('unavailable');
  });

  it('reports unhealthy when subscription health fails', async () => {
    const client = {
      checkHealth: jest.fn().mockResolvedValue(undefined),
      checkSubscriptionsHealth: jest.fn().mockRejectedValue(new Error('subscription down')),
    } as unknown as PubsubClientService;
    const config = {
      get: jest.fn().mockReturnValue('projects/test/subscriptions/command'),
    } as unknown as ConfigService<AppConfig>;
    const indicator = new PubsubHealthIndicator(client, config);

    const result = await indicator.isHealthy('pubsub');

    expect(result.pubsub.status).toBe('down');
    expect(result.pubsub.message).toContain('subscription down');
  });
});
