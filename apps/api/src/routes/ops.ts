import { Router } from 'express';
import type { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Table, Order, User, MenuItem, Restaurant, Waiter, ORDER_FLOW } from '../models.js';
import { PLAN_RULES, planKey } from '../services/plans.js';
import { ACTIVE, HttpError, orderOut, placeOrder, totalOf } from '../services/orders.js';
import { requireRole } from '../middleware/auth.js';

// Mounted at /api/ops behind requireAuth. All queries are scoped to the signed-in restaurant.
export const opsRouter = Router();
const manage = requireRole('owner', 'manager');
const staff = requireRole('owner', 'manager', 'waiter');
const rest = (res: Response) => (res.locals.auth as { restaurantId: string }).restaurantId;
const dup = (e: unknown) => (e as { code?: number })?.code === 11000;
const bad = (res: Response, m: string) => res.status(400).json({ error: m });

opsRouter.get('/tables', async (_req, res, next) => {
  try { res.json((await Table.find({ restaurantId: rest(res) }).sort({ number: 1 }).lean()).map(t => ({ id: String(t._id), number: t.number, seats: t.seats }))); }
  catch (e) { next(e); }
});
opsRouter.post('/tables', manage, async (req, res, next) => {
  const p = z.object({ number: z.number().int().min(1).max(999), seats: z.number().int().min(1).max(50) }).safeParse(req.body);
  if (!p.success) return bad(res, 'Enter a table number (1-999) and seats (1-50)');
  try { const t = await Table.create({ restaurantId: rest(res), ...p.data }); res.status(201).json({ id: String(t._id), number: t.number, seats: t.seats }); }
  catch (e) { if (dup(e)) return res.status(409).json({ error: 'That table number already exists' }); next(e); }
});
opsRouter.delete('/tables/:id', manage, async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid table');
  try { await Table.deleteOne({ _id: req.params.id, restaurantId: rest(res) }); res.json({ ok: true }); } catch (e) { next(e); }
});

opsRouter.get('/orders', async (_req, res, next) => {
  try { res.json((await Order.find({ restaurantId: rest(res) }).sort({ createdAt: -1 }).limit(2000).lean()).map(orderOut)); } catch (e) { next(e); }
});
opsRouter.post('/orders', staff, async (req, res, next) => {
  const p = z.object({ tableNumber: z.number().int().min(1), note: z.string().max(300).optional(),
    items: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1).max(50) })).min(1).max(40) }).safeParse(req.body);
  if (!p.success) return bad(res, 'Pick a table and at least one item');
  try {
    const order = await placeOrder({ restaurantId: rest(res), tableNumber: p.data.tableNumber, lines: p.data.items, note: p.data.note ?? '', source: 'staff' });
    res.status(201).json(orderOut(order));
  } catch (e) { if (e instanceof HttpError) return bad(res, e.message); next(e); }
});
opsRouter.patch('/orders/:id', requireRole('owner', 'manager', 'waiter', 'kitchen'), async (req, res, next) => {
  const p = z.object({ status: z.enum(ORDER_FLOW) }).safeParse(req.body);
  if (!p.success || !mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid status');
  // An order only becomes Completed when it is paid (see /pay below or the customer's online payment).
  if (p.data.status === 'Completed') return bad(res, 'Record the payment to complete an order');
  try {
    const o = await Order.findOneAndUpdate({ _id: req.params.id, restaurantId: rest(res), status: ACTIVE }, { status: p.data.status }, { new: true }).lean();
    return o ? res.json(orderOut(o)) : res.status(404).json({ error: 'Order not found or already closed' });
  } catch (e) { next(e); }
});
// Staff records a counter payment after the meal (Cash / UPI / Card); this frees the table.
opsRouter.post('/orders/:id/pay', staff, async (req, res, next) => {
  const p = z.object({ method: z.enum(['Cash', 'UPI', 'Card']) }).safeParse(req.body);
  if (!p.success || !mongoose.isValidObjectId(req.params.id)) return bad(res, 'Choose Cash, UPI or Card');
  try {
    const o = await Order.findOneAndUpdate({ _id: req.params.id, restaurantId: rest(res), status: 'Served', paymentStatus: 'Unpaid' },
      { paymentStatus: 'Paid', paymentMethod: p.data.method, paidAt: new Date(), status: 'Completed' }, { new: true }).lean();
    return o ? res.json(orderOut(o)) : res.status(409).json({ error: 'Only a served, unpaid order can be paid' });
  } catch (e) { next(e); }
});

opsRouter.get('/analytics', manage, async (req, res, next) => {
  try {
    const orders = await Order.find({ restaurantId: rest(res), status: { $ne: 'Cancelled' } }).lean();
    const total = (o: any) => totalOf(o);
    const day = new Date().setHours(0, 0, 0, 0), top: Record<string, number> = {};
    orders.forEach(o => o.items.forEach((i: any) => { top[i.name] = (top[i.name] || 0) + i.qty; }));
    res.json({
      orders: orders.length, revenue: orders.reduce((a, o) => a + total(o), 0),
      todayOrders: orders.filter(o => +o.createdAt >= day).length, todayRevenue: orders.filter(o => +o.createdAt >= day).reduce((a, o) => a + total(o), 0),
      top: Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, qty]) => ({ name, qty }))
    });
  } catch (e) { next(e); }
});

opsRouter.get('/staff', manage, async (_req, res, next) => {
  try { res.json((await User.find({ restaurantId: rest(res) }).lean()).map(u => ({ id: String(u._id), name: u.name, email: u.email, role: u.role }))); } catch (e) { next(e); }
});

// ---- Restaurant profile, onboarding, plan ----
const profileOut = (r: any) => ({
  id: String(r._id), name: r.name, plan: planKey(r.plan), yearly: Boolean(r.yearly), onboarded: Boolean(r.onboarded),
  businessType: r.businessType ?? '', cuisines: r.cuisines ?? [], ownerName: r.ownerName ?? '', phone: r.phone ?? '', city: r.city ?? '', address: r.address ?? '', hours: r.hours ?? ''
});
opsRouter.get('/restaurant', async (_req, res, next) => {
  try { const r = await Restaurant.findById(rest(res)).lean(); return r ? res.json(profileOut(r)) : res.status(404).json({ error: 'Restaurant not found' }); } catch (e) { next(e); }
});
const short = (n: number) => z.string().trim().max(n);
opsRouter.put('/restaurant/onboarding', manage, async (req, res, next) => {
  const p = z.object({
    businessType: z.string().trim().min(1).max(40), cuisines: z.array(z.string().trim().min(1).max(40)).min(1).max(20),
    name: z.string().trim().min(2).max(120), ownerName: z.string().trim().min(1).max(100),
    phone: short(30).default(''), city: short(80).default(''), address: short(200).default(''), hours: short(80).default('')
  }).safeParse(req.body);
  if (!p.success) return bad(res, 'Business name and owner name are required');
  try {
    const restaurantId = rest(res);
    const r = await Restaurant.findByIdAndUpdate(restaurantId, { ...p.data, onboarded: true }, { new: true }).lean();
    // Like the original prototype: a new restaurant starts with 20 tables.
    if (!(await Table.exists({ restaurantId }))) {
      await Table.insertMany(Array.from({ length: 20 }, (_, i) => ({ restaurantId, number: i + 1, seats: 4 })));
    }
    return r ? res.json(profileOut(r)) : res.status(404).json({ error: 'Restaurant not found' });
  } catch (e) { next(e); }
});
// Plan changes are simulated (no billing yet), same as the original prototype.
opsRouter.patch('/plan', requireRole('owner'), async (req, res, next) => {
  const p = z.object({ plan: z.enum(['free', 'starter', 'business', 'premium']).optional(), yearly: z.boolean().optional() }).safeParse(req.body);
  if (!p.success) return bad(res, 'Invalid plan');
  try {
    const restaurantId = rest(res);
    if (p.data.plan) {
      const count = await Waiter.countDocuments({ restaurantId });
      if (count > PLAN_RULES[p.data.plan].waiters) return bad(res, `Remove waiters first: ${p.data.plan} allows ${PLAN_RULES[p.data.plan].waiters}`);
    }
    const r = await Restaurant.findByIdAndUpdate(restaurantId, p.data, { new: true }).lean();
    return r ? res.json(profileOut(r)) : res.status(404).json({ error: 'Restaurant not found' });
  } catch (e) { next(e); }
});

// ---- Waiters (name + assigned table, limited by plan) ----
const waiterOut = (w: any) => ({ id: String(w._id), name: w.name, table: w.table ?? null });
opsRouter.get('/waiters', async (_req, res, next) => {
  try { res.json((await Waiter.find({ restaurantId: rest(res) }).sort({ createdAt: 1 }).lean()).map(waiterOut)); } catch (e) { next(e); }
});
opsRouter.post('/waiters', manage, async (req, res, next) => {
  const p = z.object({ name: z.string().trim().min(1).max(60), table: z.number().int().min(1).max(999).optional() }).safeParse(req.body);
  if (!p.success) return bad(res, 'Waiter name is required');
  try {
    const restaurantId = rest(res);
    const plan = planKey((await Restaurant.findById(restaurantId).select('plan').lean())?.plan);
    if (await Waiter.countDocuments({ restaurantId }) >= PLAN_RULES[plan].waiters) return bad(res, `${plan} plan allows ${PLAN_RULES[plan].waiters} waiters. Upgrade to add more.`);
    res.status(201).json(waiterOut(await Waiter.create({ restaurantId, ...p.data })));
  } catch (e) { next(e); }
});
opsRouter.delete('/waiters/:id', manage, async (req, res, next) => {
  if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Invalid waiter');
  try { await Waiter.deleteOne({ _id: req.params.id, restaurantId: rest(res) }); res.json({ ok: true }); } catch (e) { next(e); }
});

// ---- Clearly labelled demo data (60 completed orders over the last week) ----
opsRouter.post('/demo', manage, async (_req, res, next) => {
  try {
    const restaurantId = rest(res);
    const menu = await MenuItem.find({ restaurantId }).limit(30).lean();
    if (!menu.length) return bad(res, 'Add a few menu items first, then load demo data');
    const tables = (await Table.find({ restaurantId }).lean()).map(t => t.number);
    if (!tables.length) return bad(res, 'Add tables first');
    const hours = [12, 13, 13, 19, 20, 20, 21, 14, 18], DAY = 864e5;
    const start = ((await Restaurant.findByIdAndUpdate(restaurantId, { $inc: { orderSeq: 60 } }, { new: true }).select('orderSeq').lean())?.orderSeq ?? 60) - 59;
    const docs = Array.from({ length: 60 }, (_, i) => {
      const m = menu[i % menu.length]!;
      const d = new Date(Date.now() - Math.floor(Math.random() * 6 * DAY)); d.setHours(hours[i % hours.length]!, 10, 0, 0);
      return { restaurantId, seq: start + i, tableNumber: tables[i % tables.length], items: [{ name: m.name, price: m.price, qty: 1 + (i % 3), note: '' }],
        status: 'Completed', paymentStatus: 'Paid', paymentMethod: 'UPI', paidAt: d, source: 'demo', demo: true, createdAt: d, updatedAt: d };
    });
    await Order.insertMany(docs, { timestamps: false } as never);
    res.status(201).json({ added: docs.length });
  } catch (e) { next(e); }
});
opsRouter.delete('/demo', manage, async (_req, res, next) => {
  try { const r = await Order.deleteMany({ restaurantId: rest(res), demo: true }); res.json({ removed: r.deletedCount }); } catch (e) { next(e); }
});
