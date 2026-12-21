import { IdempotencyKey, Uuid } from '@adapter/contracts';
import type { z } from 'zod';
import { AppError } from './errors.js';

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  throw new AppError('VALIDATION_FAILED', 400, 'Invalid request', r.error.issues.slice(0, 50).map(i => ({
    path: i.path.join('.'),
    message: i.message.slice(0, 120),
  })));
}

export function idempotencyKey(headers: Record<string, unknown>): string {
  const v = headers['idempotency-key'];
  const r = IdempotencyKey.safeParse(Array.isArray(v) ? undefined : v);
  if (!r.success) throw new AppError('VALIDATION_FAILED', 400, 'Idempotency-Key header is required (16-128 chars [A-Za-z0-9_-])');
  return r.data;
}

export function uuidParam(v: unknown): string {
  const r = Uuid.safeParse(v);
  // Malformed ids are indistinguishable from foreign ids: both are "not found".
  if (!r.success) throw new AppError('NOT_FOUND', 404);
  return r.data;
}
