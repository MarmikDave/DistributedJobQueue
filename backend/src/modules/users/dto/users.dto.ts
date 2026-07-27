import {
  IsEmail,
  IsString,
  IsEnum,
  MinLength,
  MaxLength,
  IsBoolean,
  IsOptional,
} from 'class-validator';

export class CreateUserDto {
  @IsEmail()
  email: string;

  @IsString()
  @MinLength(6)
  @MaxLength(100)
  password: string;

  @IsEnum(['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER'])
  role: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';
}

export class UpdateUserDto {
  @IsEnum(['OWNER', 'ADMIN', 'DEVELOPER', 'VIEWER'])
  @IsOptional()
  role?: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';

  @IsBoolean()
  @IsOptional()
  isActive?: boolean;
}
