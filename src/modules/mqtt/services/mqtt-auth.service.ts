import { Injectable, Logger } from '@nestjs/common';
import { DeviceService } from '../../device/services/device.service';
import type { AuthenticationRequest, AuthenticationResult } from 'rmqtt-js';

@Injectable()
export class MqttAuthService {
  private readonly logger = new Logger(MqttAuthService.name);

  constructor(private readonly deviceService: DeviceService) {}

  /**
   * Authenticate MQTT client using device credentials
   * This hook is called whenever a client attempts to connect
   */
  async authenticateClient(authRequest: AuthenticationRequest): Promise<AuthenticationResult> {
    const { clientId, username, password, remoteAddr } = authRequest;

    this.logger.debug(
      `Authentication attempt: clientId=${clientId}, username=${username}, from=${remoteAddr}`,
    );

    // Require both username and password
    if (!username || !password) {
      this.logger.warn(
        `Authentication denied - missing credentials: clientId=${clientId}, from=${remoteAddr}`,
      );
      return {
        allow: false,
        superuser: false,
        reason: 'Username and password are required',
      };
    }

    // Require clientId to match username for device authentication
    if (clientId !== username) {
      this.logger.warn(
        `Authentication denied - clientId/username mismatch: clientId=${clientId}, username=${username}, from=${remoteAddr}`,
      );
      return {
        allow: false,
        superuser: false,
        reason: 'Client ID and username must match for device authentication',
      };
    }

    try {
      // Validate credentials against device database
      const device = await this.deviceService.validateCredentials(username, password);

      if (device) {
        this.logger.log(
          `Authentication successful: clientId=${clientId}, username=${username}, deviceId=${device.id}`,
        );
        return {
          allow: true,
          superuser: false,
          reason: 'Valid device credentials',
        };
      } else {
        this.logger.warn(
          `Authentication failed - invalid credentials: clientId=${clientId}, username=${username}, from=${remoteAddr}`,
        );
        return {
          allow: false,
          superuser: false,
          reason: 'Invalid credentials or inactive device',
        };
      }
    } catch (error) {
      this.logger.error(
        `Authentication error: clientId=${clientId}, username=${username}`,
        error,
      );
      return {
        allow: false,
        superuser: false,
        reason: 'Authentication service error',
      };
    }
  }
}