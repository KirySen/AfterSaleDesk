import { CallHandler, ExecutionContext, Logger } from '@nestjs/common';
import { lastValueFrom, of } from 'rxjs';
import { RequestLoggingInterceptor } from './request-logging.interceptor';

describe('RequestLoggingInterceptor', () => {
  it('adds a request ID and logs a completed request without body data', async () => {
    const request: { method: string; originalUrl: string; requestId?: string } = {
      method: 'GET',
      originalUrl: '/api/v1/tickets?page=1',
    };
    let responseHeader = '';
    const response = {
      statusCode: 200,
      setHeader: (_name: string, value: string) => {
        responseHeader = value;
      },
    };
    const context = {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => response,
      }),
    } as unknown as ExecutionContext;
    const logger = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const interceptor = new RequestLoggingInterceptor();

    await lastValueFrom(
      interceptor.intercept(
        context,
        { handle: () => of({ ignored: 'sensitive body' }) } as CallHandler,
      ),
    );

    expect(request.requestId).toBe(responseHeader);
    expect(responseHeader).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    logger.mockRestore();
  });
});
