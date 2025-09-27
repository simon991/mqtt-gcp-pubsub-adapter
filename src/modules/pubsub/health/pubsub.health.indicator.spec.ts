import { PubsubHealthIndicator } from './pubsub.health.indicator';
import { PubsubClientService } from '../services/pubsub-client.service';

describe('PubsubHealthIndicator', () => {
  it('reports healthy when client check passes', async () => {
    const client = { checkHealth: jest.fn().mockResolvedValue(undefined) } as unknown as PubsubClientService;
    const indicator = new PubsubHealthIndicator(client);

    const result = await indicator.isHealthy('pubsub');

    expect(client.checkHealth).toHaveBeenCalled();
    expect(result.pubsub.status).toBe('up');
  });

  it('reports unhealthy when client throws', async () => {
    const client = { checkHealth: jest.fn().mockRejectedValue(new Error('unavailable')) } as unknown as PubsubClientService;
    const indicator = new PubsubHealthIndicator(client);

    const result = await indicator.isHealthy('pubsub');

    expect(result.pubsub.status).toBe('down');
    expect(result.pubsub.message).toContain('unavailable');
  });
});
