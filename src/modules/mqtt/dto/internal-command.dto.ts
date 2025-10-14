import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Max, Min } from 'class-validator';

export class InternalCommandDto {
  @IsString()
  @IsNotEmpty()
  deviceUsername!: string;

  @IsString()
  @IsNotEmpty()
  deviceName!: string;

  @IsString()
  @IsNotEmpty()
  payloadBase64!: string;

  @IsOptional()
  @IsString()
  commandId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2)
  qos?: number;

  @IsOptional()
  @IsBoolean()
  retain?: boolean;
}
