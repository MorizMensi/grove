import type { NextFunction, Request, Response } from 'express';

/**
 * Reject state-changing requests when the `--allow-edits` flag is
 * absent. This is the *real* gate: UI hiding is cosmetic.
 * A hostile tab cannot flip the flag from the browser.
 */
export function requireEdits(allowEdits: boolean) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    if (!allowEdits) {
      res.status(403).json({ error: 'edits-disabled' });
      return;
    }
    next();
  };
}
