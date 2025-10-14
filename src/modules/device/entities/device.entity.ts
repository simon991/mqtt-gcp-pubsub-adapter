import 'reflect-metadata';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import { Exclude, Expose } from 'class-transformer';
import * as bcrypt from 'bcryptjs';

@Exclude()
@Entity('devices')
@Index('idx_device_username', ['username'], { unique: true })
@Index('idx_device_name', ['deviceName'], { unique: true })
export class Device {
  @Expose()
  @PrimaryGeneratedColumn()
  id: number;

  @Expose()
  @Column({ name: 'device_name', unique: true })
  deviceName: string;

  @Expose()
  @Column({ unique: true })
  username: string;

  @Exclude()
  @Column({ name: 'password_hash' })
  passwordHash: string;

  @Expose()
  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @Expose()
  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @Expose()
  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  // Virtual field for password (not stored in database)
  @Exclude()
  password?: string;

  async validatePassword(password: string): Promise<boolean> {
    return bcrypt.compare(password, this.passwordHash);
  }

}