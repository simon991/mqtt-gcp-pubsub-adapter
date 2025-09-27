import 'reflect-metadata';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Device } from './device.entity';

export enum DeviceEventType {
  CONNECT = 'connect',
  DISCONNECT = 'disconnect',
  PUBLISH = 'publish',
  SUBSCRIBE = 'subscribe',
  UNSUBSCRIBE = 'unsubscribe',
  AUTH_SUCCESS = 'auth_success',
  AUTH_FAILED = 'auth_failed',
}

@Entity('device_activity')
@Index('idx_device_activity_device_id', ['deviceId'])
@Index('idx_device_activity_timestamp', ['timestamp'])
@Index('idx_device_activity_event_type', ['eventType'])
export class DeviceActivity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'device_id', nullable: true })
  deviceId?: number;

  @Column({
    name: 'event_type',
    type: 'enum',
    enum: DeviceEventType,
  })
  eventType: DeviceEventType;

  @Column({ nullable: true })
  topic?: string;

  @Column({ type: 'text', nullable: true })
  payload?: string;

  @Column({ name: 'remote_addr', nullable: true })
  remoteAddr?: string;

  @CreateDateColumn()
  timestamp: Date;

  @ManyToOne(() => Device, { onDelete: 'CASCADE', nullable: true })
  @JoinColumn({ name: 'device_id' })
  device: Device;
}