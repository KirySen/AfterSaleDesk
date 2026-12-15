import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Observable, tap } from 'rxjs';

interface LoggedRequest {
  method?: string;
  originalUrl?: string;
  url?: string;
  requestId?: string;
}

interface LoggedResponse {
  statusCode: number;
  setHeader(name: string, value: string): void;
}

@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(RequestLoggingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<LoggedRequest>();
    const response = http.getResponse<LoggedResponse>();
    const requestId = randomUUID();
    const startedAt = Date.now();
    request.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);
    const path = request.originalUrl ?? request.url ?? '/';

    return next.handle().pipe(
      tap({
        complete: () => {
          this.logger.log(
            `${requestId} ${request.method ?? 'HTTP'} ${path} ${response.statusCode} ${Date.now() - startedAt}ms`,
          );
        },
        error: () => {
          this.logger.warn(
            `${requestId} ${request.method ?? 'HTTP'} ${path} ${response.statusCode} ${Date.now() - startedAt}ms`,
          );
        },
      }),
    );
  }
}
