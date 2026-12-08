import type { Request, Response, NextFunction } from 'express';
import { User } from '../models.js';

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  try {
    if (!req.session.userId || !req.session.restaurantId) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const user = await User.findOne({
      _id: req.session.userId,
      restaurantId: req.session.restaurantId,
      active: true
    }).select('_id restaurantId role name email');
    if (!user) {
      req.session.destroy(() => undefined);
      return res.status(401).json({ error: 'Session is no longer valid' });
    }
    res.locals.auth = {
      userId: user.id,
      restaurantId: user.restaurantId.toString(),
      role: user.role,
      user
    };
    next();
  } catch (error) { next(error); }
}

export function requireRole(...roles: Array<'owner'|'manager'|'waiter'|'kitchen'>) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const auth = res.locals.auth as { role?: string } | undefined;
    if (!auth || !roles.includes(auth.role as never)) {
      return res.status(403).json({ error: 'Insufficient permissions' });
    }
    next();
  };
}
