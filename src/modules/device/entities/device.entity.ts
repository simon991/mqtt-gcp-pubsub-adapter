import 'reflect-metadata';
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';
import * as bcrypt from 'bcryptjs';

@Entity('devices')
@Index('idx_device_username', ['username'], { unique: true })
@Index('idx_device_name', ['deviceName'], { unique: true })
export class Device {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'device_name', unique: true })
  deviceName: string;

  @Column({ unique: true })
  username: string;

  @Column({ name: 'password_hash' })
  passwordHash: string;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;

  // Virtual field for password (not stored in database)
  password?: string;

  async validatePassword(password: string): Promise<boolean> {
    return bcrypt.compare(password, this.passwordHash);
  }

  toJSON() {
    const { passwordHash, password, ...result } = this;
    return result;
  }
}