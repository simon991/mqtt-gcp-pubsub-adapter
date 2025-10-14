import { RedisHealthIndicator } from './redis.health.indicator';
import { ConnectionRegistryService } from '../services/connection-registry.service';

describe('RedisHealthIndicator', () => {
  it('reports healthy when ping succeeds', async () => {
    const registry = {
      ping: jest.fn().mockResolvedValue(undefined),
    } as unknown as ConnectionRegistryService;

    const indicator = new RedisHealthIndicator(registry);

    const result = await indicator.isHealthy('redis');

    expect(registry.ping).toHaveBeenCalled();
    expect(result.redis.status).toBe('up');
  });

  it('reports unhealthy when ping fails', async () => {
    const registry = {
      ping: jest.fn().mockRejectedValue(new Error('connection refused')),
    } as unknown as ConnectionRegistryService;

    const indicator = new RedisHealthIndicator(registry);

    const result = await indicator.isHealthy('redis');

    expect(result.redis.status).toBe('down');
    expect(result.redis.message).toContain('connection refused');
  });
});
