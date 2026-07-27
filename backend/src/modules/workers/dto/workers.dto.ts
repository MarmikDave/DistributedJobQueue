import {
  IsString,
  IsInt,
  IsArray,
  IsNotEmpty,
  Min,
  Max,
  MaxLength,
} from 'class-validator';

export class RegisterWorkerDto {
  @IsString()
  @IsNotEmpty()
  tenantId: string;

  @IsString()
  @IsNotEmpty()
  workerId: string;

  @IsString()
  @IsNotEmpty()
  hostname: string;

  @IsArray()
  @IsString({ each: true })
  queueNames: string[];

  @IsInt()
  @Min(1)
  @Max(100)
  maxConcurrency: number;

  @IsString()
  @IsNotEmpty()
  version: string;
}

export class HeartbeatDto {
  @IsString()
  @IsNotEmpty()
  tenantId: string;

  @IsInt()
  @Min(0)
  activeJobs: number;
}

export class DeregisterDto {
  @IsString()
  @IsNotEmpty()
  tenantId: string;
}
