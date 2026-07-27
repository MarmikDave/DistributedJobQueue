import {
  IsString,
  IsInt,
  IsOptional,
  IsEnum,
  Min,
  Max,
  IsObject,
  IsNotEmpty,
  IsDateString,
  MaxLength,
} from 'class-validator';
import { Type } from 'class-transformer';

export class EnqueueJobDto {
  @IsObject()
  @IsNotEmpty()
  payload: Record<string, any>;

  @IsInt()
  @Min(1)
  @Max(10)
  @IsOptional()
  priority?: number = 5;

  @IsInt()
  @Min(0)
  @IsOptional()
  delayMs?: number;

  @IsDateString()
  @IsOptional()
  scheduledAt?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  ttlSeconds?: number;

  @IsString()
  @MaxLength(255)
  @IsOptional()
  idempotencyKey?: string;

  @IsInt()
  @Min(1)
  @Max(10)
  @IsOptional()
  maxAttempts?: number;

  @IsString()
  @IsOptional()
  cron?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  timeoutSeconds?: number;
}

export class ListJobsDto {
  @IsString()
  @IsOptional()
  status?: string;

  @IsDateString()
  @IsOptional()
  from?: string;

  @IsDateString()
  @IsOptional()
  to?: string;

  @IsInt()
  @Min(1)
  @IsOptional()
  @Type(() => Number)
  page?: number = 1;

  @IsInt()
  @Min(1)
  @Max(200)
  @IsOptional()
  @Type(() => Number)
  limit?: number = 50;
}
