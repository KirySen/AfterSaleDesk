import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../../common/database/prisma.service';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check() {
    await this.prisma.$queryRaw`SELECT 1`;

    return {
      status: 'ok',
      service: 'aftersale-api',
      database: 'connected',
      timestamp: new Date().toISOString(),
    };
  }
}
