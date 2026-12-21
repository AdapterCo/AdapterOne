import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { ErrorCode } from '@adapter/contracts';
import type { FastifyReply, FastifyRequest } from 'fastify';

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    message?: string,
    public readonly issues?: { path: string; message: string }[],
  ) {
    super(message ?? code);
  }
}
export const notFound = () => new AppError('NOT_FOUND', 404);
export const forbidden = (m?: string) => new AppError('FORBIDDEN', 403, m);
export const conflict = (code: ErrorCode, m?: string) => new AppError(code, 409, m);

const FASTIFY_CODES: Record<string, [ErrorCode, number]> = {
  FST_ERR_CTP_BODY_TOO_LARGE: ['PAYLOAD_TOO_LARGE', 413],
  FST_ERR_CTP_INVALID_MEDIA_TYPE: ['UNSUPPORTED_MEDIA_TYPE', 415],
  FST_ERR_CTP_EMPTY_JSON_BODY: ['VALIDATION_FAILED', 400],
  FST_ERR_CTP_INVALID_CONTENT_LENGTH: ['VALIDATION_FAILED', 400],
};

/**
 * Single error boundary: stable error codes, correlation id, never stack traces,
 * SQL, provider payloads or secrets in responses or logs.
 */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Errors');
  catch(e: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const reply = http.getResponse<FastifyReply>();
    const req = http.getRequest<FastifyRequest>();
    const correlationId = String(req.id);
    let status = 500;
    let body: Record<string, unknown> = { error: 'INTERNAL_ERROR' };
    const code = (e as { code?: unknown })?.code;
    if (e instanceof AppError) {
      status = e.status;
      body = { error: e.code, ...(e.message !== e.code ? { message: e.message } : {}), ...(e.issues ? { issues: e.issues } : {}) };
    } else if (typeof code === 'string' && FASTIFY_CODES[code]) {
      const [c, s] = FASTIFY_CODES[code]!;
      status = s; body = { error: c };
    } else if (e instanceof SyntaxError || (e as { statusCode?: number })?.statusCode === 400) {
      status = 400; body = { error: 'VALIDATION_FAILED', message: 'Malformed request' };
    } else if (e instanceof HttpException) {
      status = e.getStatus();
      body = { error: status === 404 ? 'NOT_FOUND' : status === 403 ? 'FORBIDDEN' : status === 401 ? 'UNAUTHENTICATED' : status === 429 ? 'RATE_LIMITED' : status < 500 ? 'VALIDATION_FAILED' : 'INTERNAL_ERROR' };
    } else {
      // Log only the class and a code, never the message (may contain SQL params or secrets).
      this.log.error(`unhandled ${(e as Error)?.name ?? 'Error'} code=${typeof code === 'string' ? code : '-'} correlation=${correlationId}`);
    }
    void reply.status(status).header('content-type', 'application/json; charset=utf-8').send({ ...body, correlationId });
  }
}
