import type { Request, RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../utils/AppError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import type { Types } from 'mongoose';

export const oid = z.string().regex(/^[a-f0-9]{24}$/i);
export function endpoint(
  handler: (user: Types.ObjectId, req: Request) => Promise<unknown>,
): RequestHandler {
  return async (req, res, next) => {
    try {
      if (!req.user) throw new AppError('Sign in first', 401);
      res.set('Cache-Control', 'private, no-store');
      sendSuccess(res, await handler(req.user._id, req));
    } catch (error) {
      next(
        error instanceof z.ZodError
          ? new AppError('Invalid input: ' + error.issues[0].path.join('.'), 400)
          : error,
      );
    }
  };
}
