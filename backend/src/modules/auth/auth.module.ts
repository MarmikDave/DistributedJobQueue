import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { User } from '../../infrastructure/database/entities/user.entity';
import { Tenant } from '../../infrastructure/database/entities/tenant.entity';
import { RefreshToken } from '../../infrastructure/database/entities/refresh-token.entity';
import { getOrGenerateKeys } from '../../infrastructure/auth/keys.util';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    TypeOrmModule.forFeature([User, Tenant, RefreshToken]),
    JwtModule.registerAsync({
      useFactory: () => {
        const keys = getOrGenerateKeys();
        return {
          privateKey: keys.privateKey,
          publicKey: keys.publicKey,
          signOptions: {
            algorithm: 'RS256',
          },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtStrategy],
  exports: [AuthService, PassportModule, JwtModule],
})
export class AuthModule {}
