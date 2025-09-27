import { Exclude, Expose } from 'class-transformer';

export class DeviceResponseDto {
  @Expose()
  id: number;

  @Expose()
  deviceName: string;

  @Expose()
  username: string;

  @Expose()
  isActive: boolean;

  @Expose()
  createdAt: Date;

  @Expose()
  updatedAt: Date;

  @Exclude()
  passwordHash: string;
}