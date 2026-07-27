import {
  IsString,
  IsInt,
  IsOptional,
  IsEnum,
  Min,
  Max,
  MinLength,
  MaxLength,
  Matches,
} from 'class-validator';

export class CreateQueueDto {
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  @Matches(/^[a-zA-Z0-9_-]+$/)
  name: string;

  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  maxConcurrency?: number = 5;

  @IsInt()
  @Min(1)
  @Max(10)
  @IsOptional()
  defaultPriority?: number = 5;

  @IsInt()
  @Min(0)
  @Max(10)
  @IsOptional()
  maxRetries?: number = 3;

  @IsEnum(['fixed', 'linear', 'exponential'])
  @IsOptional()
  backoffType?: 'fixed' | 'linear' | 'exponential' = 'exponential';

  @IsInt()
  @Min(100)
  @Max(60000)
  @IsOptional()
  backoffBaseMs?: number = 1000;

  @IsInt()
  @Min(1000)
  @Max(3600000)
  @IsOptional()
  backoffMaxMs?: number = 60000;

  @IsInt()
  @Min(1)
  @IsOptional()
  rateLimitRpm?: number;

  @IsInt()
  @Min(1)
  @IsOptional()
  maxDepth?: number;
}

export class UpdateQueueDto {
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  maxConcurrency?: number;

  @IsInt()
  @Min(1)
  @Max(10)
  @IsOptional()
  defaultPriority?: number;

  @IsInt()
  @Min(0)
  @Max(10)
  @IsOptional()
  maxRetries?: number;

  @IsEnum(['fixed', 'linear', 'exponential'])
  @IsOptional()
  backoffType?: 'fixed' | 'linear' | 'exponential';

  @IsInt()
  @Min(100)
  @Max(60000)
  @IsOptional()
  backoffBaseMs?: number;

  @IsInt()
  @Min(1000)
  @Max(3600000)
  @IsOptional()
  backoffMaxMs?: number;

  @IsInt()
  @Min(1)
  @IsOptional()
  rateLimitRpm?: number;

  @IsInt()
  @Min(1)
  @IsOptional()
  maxDepth?: number;
}
