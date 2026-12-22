import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

export interface ErrorResponseBody {
  statusCode: number;
  error: string;
  message: string | string[];
  timestamp: string;
  path: string;
  requestId?: string;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request & { requestId?: string }>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message: string | string[] = 'An unexpected error occurred';

    if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
        error = exception.name;
      } else if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const body = exceptionResponse as Record<string, unknown>;
        if (typeof body.error === 'string') {
          error = body.error;
        } else {
          error = exception.name;
        }
        if (typeof body.message === 'string' || Array.isArray(body.message)) {
          message = body.message as string | string[];
        } else {
          message = exception.message;
        }
      }
    }

    // Use pathname only — never log or return query strings, stacks, SQL, or credentials.
    const safePath = request.path || '/';

    this.logger.error(
      JSON.stringify({
        event: 'http_exception',
        requestId: request.requestId,
        method: request.method,
        path: safePath,
        statusCode,
        errorName: exception instanceof Error ? exception.name : 'UnknownException',
      }),
    );

    const payload: ErrorResponseBody = {
      statusCode,
      error,
      message,
      timestamp: new Date().toISOString(),
      path: safePath,
      ...(request.requestId ? { requestId: request.requestId } : {}),
    };

    response.status(statusCode).json(payload);
  }
}
