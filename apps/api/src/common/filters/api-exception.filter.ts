import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

interface ErrorRequest {
  method?: string;
  originalUrl?: string;
  url?: string;
  requestId?: string;
}

interface ErrorResponse {
  status(code: number): {
    json(body: unknown): void;
  };
}

@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<ErrorRequest>();
    const response = http.getResponse<ErrorResponse>();
    const mapped = this.mapException(exception);
    const requestId = request.requestId ?? 'unknown';

    if (mapped.statusCode >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        `${requestId} ${request.method ?? 'HTTP'} ${request.originalUrl ?? request.url ?? '/'} ${exception instanceof Error ? exception.message : 'Unknown error'}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response.status(mapped.statusCode).json({
      statusCode: mapped.statusCode,
      code: mapped.code,
      message: mapped.message,
      ...(mapped.details !== undefined ? { details: mapped.details } : {}),
      path: request.originalUrl ?? request.url ?? '/',
      requestId,
      timestamp: new Date().toISOString(),
    });
  }

  private mapException(exception: unknown): {
    statusCode: number;
    code: string;
    message: string | string[];
    details?: unknown;
  } {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const body = exception.getResponse();
      const message =
        typeof body === 'string'
          ? body
          : typeof body === 'object' && body !== null && 'message' in body
            ? (body as { message: string | string[] }).message
            : exception.message;
      const suppliedCode =
        typeof body === 'object' && body !== null && 'code' in body
          ? String((body as { code: unknown }).code)
          : undefined;
      const details =
        typeof body === 'object' && body !== null && 'details' in body
          ? (body as { details: unknown }).details
          : undefined;
      return {
        statusCode,
        code:
          suppliedCode ??
          (statusCode === HttpStatus.BAD_REQUEST
            ? 'VALIDATION_ERROR'
            : `HTTP_${statusCode}`),
        message,
        details,
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      const knownErrors: Record<
        string,
        { statusCode: number; code: string; message: string }
      > = {
        P2002: {
          statusCode: HttpStatus.CONFLICT,
          code: 'RESOURCE_ALREADY_EXISTS',
          message: 'A resource with these values already exists',
        },
        P2025: {
          statusCode: HttpStatus.NOT_FOUND,
          code: 'RESOURCE_NOT_FOUND',
          message: 'Resource not found',
        },
        P2003: {
          statusCode: HttpStatus.BAD_REQUEST,
          code: 'INVALID_RELATION',
          message: 'A related resource is invalid',
        },
      };
      return (
        knownErrors[exception.code] ?? {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          code: 'DATABASE_ERROR',
          message: 'An unexpected database error occurred',
        }
      );
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
    };
  }
}
