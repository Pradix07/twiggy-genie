import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export interface RequestWithId extends Request {
  requestId?: string;
}

/**
 * Emits structured JSON access logs per request without logging headers,
 * cookies, request bodies, or credentials.
 */
@Injectable()
export class RequestLoggingMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: RequestWithId, res: Response, next: NextFunction): void {
    const startMs = Date.now();
    const incomingId = req.header('x-request-id');
    const requestId =
      incomingId && /^[a-zA-Z0-9._-]{1,64}$/.test(incomingId) ? incomingId : randomUUID();

    req.requestId = requestId;
    res.setHeader('x-request-id', requestId);

    res.on('finish', () => {
      this.logger.log(
        JSON.stringify({
          event: 'http_request',
          requestId,
          method: req.method,
          // Use pathname only so query-string tokens/params are never logged.
          path: req.path,
          statusCode: res.statusCode,
          durationMs: Date.now() - startMs,
        }),
      );
    });

    next();
  }
}
