import {
  ArgumentsHost,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiExceptionFilter } from './api-exception.filter';

describe('ApiExceptionFilter', () => {
  const loggerError = jest.spyOn(Logger.prototype, 'error');
  const request = {
    method: 'POST',
    originalUrl: '/api/v1/auth/login',
    requestId: 'request-1',
  };
  let responseBody: unknown;
  const response = {
    status(code: number) {
      responseBody = { statusCode: code };
      return {
        json(body: unknown) {
          responseBody = body;
        },
      };
    },
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  beforeEach(() => {
    responseBody = undefined;
    loggerError.mockImplementation(() => undefined);
  });

  afterAll(() => {
    loggerError.mockRestore();
  });

  it('preserves expected client errors and the request ID', () => {
    new ApiExceptionFilter().catch(
      new BadRequestException({ code: 'INVALID_INPUT', message: 'Bad input' }),
      host,
    );

    expect(responseBody).toMatchObject({
      statusCode: 400,
      code: 'INVALID_INPUT',
      message: 'Bad input',
      requestId: 'request-1',
    });
  });

  it('preserves structured details on client errors', () => {
    new ApiExceptionFilter().catch(
      new BadRequestException({
        code: 'INSUFFICIENT_STOCK',
        message: '库存不足',
        details: { items: [{ productId: 'p1', requested: 2, available: 1 }] },
      }),
      host,
    );

    expect(responseBody).toMatchObject({
      statusCode: 400,
      code: 'INSUFFICIENT_STOCK',
      message: '库存不足',
      details: { items: [{ productId: 'p1', requested: 2, available: 1 }] },
    });
  });

  it('maps known Prisma conflicts to a stable response', () => {
    const error = new Prisma.PrismaClientKnownRequestError('duplicate', {
      code: 'P2002',
      clientVersion: 'test',
    });
    new ApiExceptionFilter().catch(error, host);

    expect(responseBody).toMatchObject({
      statusCode: 409,
      code: 'RESOURCE_ALREADY_EXISTS',
    });
  });

  it('does not expose unexpected internal exception details', () => {
    new ApiExceptionFilter().catch(new Error('database password leaked'), host);

    expect(responseBody).toMatchObject({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      requestId: 'request-1',
    });
    expect(JSON.stringify(responseBody)).not.toContain('database password');
  });
});
