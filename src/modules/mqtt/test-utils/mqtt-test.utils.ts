import mqtt, { IClientOptions, MqttClient } from 'mqtt';
import { createServer } from 'net';
import type { AddressInfo } from 'net';

export const waitFor = async (assertion: () => void, timeout = 3000, interval = 50): Promise<void> => {
  const start = Date.now();
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      assertion();
      return;
    } catch (error) {
      if (Date.now() - start > timeout) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }
  }
};

export const getFreePort = async (): Promise<number> => {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', (error) => {
      server.close();
      reject(error);
    });
    server.listen(0, '127.0.0.1', () => {
      const address = server.address() as AddressInfo;
      server.close((closeError) => {
        if (closeError) {
          reject(closeError);
        } else {
          resolve(address.port);
        }
      });
    });
  });
};

const defaultClientOptions: IClientOptions = {
  username: 'test-device',
  password: 'test-password',
  clientId: 'test-device',
  reconnectPeriod: 0,
  connectTimeout: 2000,
  clean: true,
};

export const connectTestClient = async (
  tcpPort: number,
  clients: MqttClient[] | undefined,
  overrides: Partial<IClientOptions> = {},
): Promise<MqttClient> => {
  const options: IClientOptions = {
    ...defaultClientOptions,
    ...overrides,
  };

  return new Promise<MqttClient>((resolve, reject) => {
    const client = mqtt.connect(`mqtt://127.0.0.1:${tcpPort}`, options);

    client.once('connect', () => {
      if (clients) {
        clients.push(client);
      }
      resolve(client);
    });

    client.once('error', (error) => {
      client.end(true, () => reject(error));
    });
  });
};

export const expectConnectionFailure = async (
  tcpPort: number,
  overrides: Partial<IClientOptions> = {},
): Promise<Error> => {
  const options: IClientOptions = {
    ...defaultClientOptions,
    ...overrides,
  };

  return new Promise<Error>((resolve, reject) => {
    const client = mqtt.connect(`mqtt://127.0.0.1:${tcpPort}`, options);

    let settled = false;

    const finish = (error: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      client.end(true, () => resolve(error));
    };

    client.once('connect', () => {
      if (settled) {
        return;
      }
      settled = true;
      client.end(true, () => {
        reject(new Error('Connection was expected to fail but succeeded'));
      });
    });

    client.once('error', (error) => {
      finish(error instanceof Error ? error : new Error(String(error)));
    });

    client.once('close', () => {
      finish(new Error('Connection closed'));
    });
  });
};

export const endClient = async (client: MqttClient): Promise<void> => {
  if (client.disconnected) {
    return;
  }

  await new Promise<void>((resolve) => {
    client.end(false, undefined, () => resolve());
  });
};
