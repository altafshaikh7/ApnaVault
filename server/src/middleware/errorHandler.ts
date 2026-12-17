import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/AppError.js';
import { env } from '../config/env.js';
import { sendError } from '../utils/apiResponse.js';

export function errorHandler(
  err: Error | AppError,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if('code' in err&&err.code===11000){
    sendError(res,'A matching record already exists',409,'CONFLICT');
    return;
  }
  const isAppError = err instanceof AppError;
  const statusCode = isAppError ? err.statusCode : 500;

  // Never expose internal database/system errors or stack traces in production
  const message =
    isAppError || env.NODE_ENV !== 'production'
      ? err.message
      : 'An unexpected internal server error occurred';

  if (env.NODE_ENV !== 'test' && statusCode>=500) {
    console.error('[API] Internal request failure',statusCode);
  }

  const details = isAppError ? err.details : undefined;
  sendError(res, message, statusCode, isAppError ? undefined : 'INTERNAL_SERVER_ERROR', details);
}
