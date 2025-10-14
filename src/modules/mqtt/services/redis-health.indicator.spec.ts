import { RedisHealthIndicator } from './redis-health.indicator';
import { ConnectionRegistryService } from './connection-registry.service';

describe('RedisHealthIndicator', () => {
  it('returns healthy when ping succeeds', async () => {
    const connectionRegistry = {
      ping: jest.fn().mockResolvedValue('PONG'),
    } as unknown as ConnectionRegistryService;
    const indicator = new RedisHealthIndicator(connectionRegistry);

    const result = await indicator.isHealthy('redis');

    expect(connectionRegistry.ping).toHaveBeenCalled();
    expect(result.redis.status).toBe('up');
  });

  it('returns unhealthy when ping fails', async () => {
    const connectionRegistry = {
      ping: jest.fn().mockRejectedValue(new Error('unreachable')),
    } as unknown as ConnectionRegistryService;
    const indicator = new RedisHealthIndicator(connectionRegistry);

    const result = await indicator.isHealthy('redis');

    expect(result.redis.status).toBe('down');
    expect(result.redis.message).toContain('unreachable');
  });
});
