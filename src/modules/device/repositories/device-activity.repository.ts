import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DeviceActivity, DeviceEventType } from '../entities/device-activity.entity';

export interface CreateDeviceActivityInput {
  deviceId?: number;
  eventType: DeviceEventType;
  topic?: string;
  payload?: string;
  remoteAddr?: string;
}

@Injectable()
export class DeviceActivityRepository {
  constructor(
    @InjectRepository(DeviceActivity)
    private readonly repository: Repository<DeviceActivity>,
  ) {}

  async createActivity(input: CreateDeviceActivityInput): Promise<DeviceActivity> {
    const activity = this.repository.create({
      deviceId: input.deviceId,
      eventType: input.eventType,
      topic: input.topic,
      payload: input.payload,
      remoteAddr: input.remoteAddr,
    });

    return this.repository.save(activity);
  }

  async findRecentByDeviceId(deviceId: number, limit = 50): Promise<DeviceActivity[]> {
    return this.repository.find({
      where: { deviceId },
      order: { timestamp: 'DESC' },
      take: limit,
    });
  }
}
