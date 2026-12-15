import { Test } from '@nestjs/testing';
import { PrismaService } from './common/database/prisma.service';
import { AuthService } from './modules/auth/auth.service';
import { TicketService } from './modules/ticket/ticket.service';

describe('AppModule dependency wiring', () => {
  it('resolves authenticated ticket services without connecting to a database', async () => {
    process.env.JWT_ACCESS_SECRET =
      'test-only-secret-that-is-long-enough-for-jwt-signing';
    const { AppModule } = await import('./app.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    expect(moduleRef.get(AuthService)).toBeInstanceOf(AuthService);
    expect(moduleRef.get(TicketService)).toBeInstanceOf(TicketService);
    await moduleRef.close();
  });
});
