// Plan rules ported from the original KitchenPro prototype.
export type PlanKey = 'free' | 'starter' | 'business' | 'premium';
export const PLAN_RULES: Record<PlanKey, { price: number; waiters: number; level: number; products: number }> = {
  free: { price: 0, waiters: 2, level: 0, products: 15 },
  starter: { price: 1200, waiters: 3, level: 1, products: Infinity },
  business: { price: 3000, waiters: 4, level: 2, products: Infinity },
  premium: { price: 5000, waiters: 6, level: 3, products: Infinity }
};
// Older databases may still hold the earlier names.
export const planKey = (plan: string | undefined | null): PlanKey =>
  plan === 'professional' ? 'business' : plan === 'enterprise' ? 'premium' : (plan && plan in PLAN_RULES ? plan as PlanKey : 'free');
