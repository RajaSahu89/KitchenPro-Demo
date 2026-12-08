import 'express-session';
declare module 'express-session' {
  interface SessionData {
    userId?: string;
    restaurantId?: string;
    role?: 'owner' | 'manager' | 'waiter' | 'kitchen';
    csrfToken?: string;
  }
}
