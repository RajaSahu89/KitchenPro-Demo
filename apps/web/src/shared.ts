export type OItem = { name: string; price: number; qty: number; note: string };
export type Ord = {
  id: string; seq: number | null; tableNumber: number; items: OItem[]; note: string; status: string; createdAt: string; waiter: string;
  source: string; demo: boolean; paymentStatus: 'Unpaid' | 'Paid'; paymentMethod: string | null; paidAt: string | null; subtotal: number; total: number;
};
export type PlanName = 'free' | 'starter' | 'business' | 'premium';
export type Profile = {
  id: string; name: string; plan: PlanName; yearly: boolean; onboarded: boolean; businessType: string; cuisines: string[];
  ownerName: string; phone: string; city: string; address: string; hours: string;
};
export const FLOW = ['New', 'Accepted', 'Preparing', 'Ready', 'Served'];
export const LEVEL: Record<PlanName, number> = { free: 0, starter: 1, business: 2, premium: 3 };
export const WAITER_LIMIT: Record<PlanName, number> = { free: 2, starter: 3, business: 4, premium: 6 };
export const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
export const isActive = (o: Ord) => !['Completed', 'Cancelled'].includes(o.status);
export const when = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
