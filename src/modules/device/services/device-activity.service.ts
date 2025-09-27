import { Injectable, Logger } from '@nestjs/common';
import { Device } from '../entities/device.entity';
import { DeviceActivityRepository, CreateDeviceActivityInput } from '../repositories/device-activity.repository';
import { DeviceRepository } from '../repositories/device.repository';
import { DeviceEventType } from '../entities/device-activity.entity';

const MAX_PAYLOAD_LENGTH = 4096;

@Injectable()
export class DeviceActivityService {
  private readonly logger = new Logger(DeviceActivityService.name);

  constructor(
    private readonly activityRepository: DeviceActivityRepository,
    private readonly deviceRepository: DeviceRepository,
  ) {}

  async recordAuthSuccess(device: Device, remoteAddr?: string): Promise<void> {
    await this.recordEvent({
      deviceId: device.id,
      eventType: DeviceEventType.AUTH_SUCCESS,
      remoteAddr,
    });
  }

  async recordAuthFailure(username: string | undefined, remoteAddr?: string, reason?: string): Promise<void> {
    await this.recordEvent({
      deviceId: undefined,
      eventType: DeviceEventType.AUTH_FAILED,
      remoteAddr,
      payload: reason ? this.trimPayload(reason) : undefined,
      topic: username,
    });
  }

  async recordConnection(device: Device, remoteAddr?: string): Promise<void> {
    await this.recordEvent({
      deviceId: device.id,
      eventType: DeviceEventType.CONNECT,
      remoteAddr,
    });
  }

  async recordDisconnection(device: Device | null, remoteAddr?: string, reason?: string): Promise<void> {
    await this.recordEvent({
      deviceId: device?.id,
      eventType: DeviceEventType.DISCONNECT,
      remoteAddr,
      payload: reason ? this.trimPayload(reason) : undefined,
    });
  }

  async recordSubscription(device: Device, topicFilter: string): Promise<void> {
    await this.recordEvent({
      deviceId: device.id,
      eventType: DeviceEventType.SUBSCRIBE,
      topic: topicFilter,
    });
  }

  async recordPublish(device: Device, topic: string, payload?: string): Promise<void> {
    await this.recordEvent({
      deviceId: device.id,
      eventType: DeviceEventType.PUBLISH,
      topic,
      payload: payload ? this.trimPayload(payload) : undefined,
    });
  }

  async recordUnsubscribe(device: Device, topicFilter: string): Promise<void> {
    await this.recordEvent({
      deviceId: device.id,
      eventType: DeviceEventType.UNSUBSCRIBE,
      topic: topicFilter,
    });
  }

  async getRecentActivity(deviceId: number, limit = 20) {
    return this.activityRepository.findRecentByDeviceId(deviceId, limit);
  }

  async resolveDeviceByUsername(username: string): Promise<Device | null> {
    return this.deviceRepository.findByUsername(username);
  }

  async recordEvent(input: CreateDeviceActivityInput): Promise<void> {
    try {
      await this.activityRepository.createActivity(input);
    } catch (error) {
      this.logger.error('Failed to persist device activity', error as Error);
    }
  }

  private trimPayload(payload: string): string {
    if (payload.length <= MAX_PAYLOAD_LENGTH) {
      return payload;
    }

    return `${payload.slice(0, MAX_PAYLOAD_LENGTH)}...`;
  }
}
