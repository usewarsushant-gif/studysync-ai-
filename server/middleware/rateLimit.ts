import type { NextFunction, Response } from 'express';
import type { AuthRequest } from './auth.ts';

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    const key = req.user?.uid || req.ip || 'anonymous';
    const now = Date.now();
    const existing = buckets.get(key);

    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    if (existing.count >= maxRequests) {
      const retrySec = Math.ceil((existing.resetAt - now) / 1000);
      res.status(429).json({
        error: `Rate limit exceeded. Try again in ${retrySec} seconds.`,
      });
      return;
    }

    existing.count += 1;
    next();
  };
}
