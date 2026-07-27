import {
  IsOptional,
  IsObject,
  IsArray,
  ArrayMaxSize,
  IsUUID,
  IsString,
  IsDateString,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';

export class RetryDLQJobDto {
  @IsOptional()
  @IsObject()
  payload?: any;
}

export class BulkRetryDto {
  @IsArray()
  @ArrayMaxSize(1000)
  @IsUUID('4', { each: true })
  jobIds: string[];
}

export class GetDLQJobsDto {
  @IsOptional()
  @IsString()
  errorSearch?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number = 50;
}
