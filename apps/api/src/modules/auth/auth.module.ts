import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { LoginRateLimitService } from '../../common/security/login-rate-limit.service';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.getOrThrow<string>('JWT_ACCESS_SECRET');
        const expiresIn = Number(
          config.get('ACCESS_TOKEN_TTL_SECONDS', 900),
        );
        const refreshExpiresIn = Number(
          config.get('REFRESH_TOKEN_TTL_SECONDS', 604800),
        );
        if (secret.length < 32) {
          throw new Error('JWT_ACCESS_SECRET must be at least 32 characters');
        }
        if (!Number.isInteger(expiresIn) || expiresIn < 60) {
          throw new Error('ACCESS_TOKEN_TTL_SECONDS must be at least 60');
        }
        if (
          !Number.isInteger(refreshExpiresIn) ||
          refreshExpiresIn < 3600
        ) {
          throw new Error('REFRESH_TOKEN_TTL_SECONDS must be at least 3600');
        }
        return {
          secret,
          signOptions: { expiresIn },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, JwtAuthGuard, RolesGuard, LoginRateLimitService],
  exports: [
    AuthService,
    JwtModule,
    JwtAuthGuard,
    RolesGuard,
    LoginRateLimitService,
  ],
})
export class AuthModule {}
