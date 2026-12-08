import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Category, MenuItem, Order, Restaurant, Table } from '../models.js';
import { planKey } from '../services/plans.js';
import { ACTIVE, HttpError, orderOut, placeOrder, totalOf } from '../services/orders.js';
import { createGatewayOrder, onlinePaymentEnabled, signatureValid, testMode } from '../services/payments.js';

// Customer-facing routes opened from the table QR code. No login: access is limited to ONE table of ONE restaurant.
export const publicRouter = Router();
const bad = (res: any, m: string, status = 400) => res.status(status).json({ error: m });

publicRouter.use('/:rid/tables/:table', async (req, res, next) => {
  try {
    const rid = String(req.params.rid), table = Number(req.params.table);
    if (!mongoose.isValidObjectId(rid) || !Number.isInteger(table) || table < 1) return bad(res, 'This QR code is not valid', 404);
    const restaurant = await Restaurant.findOne({ _id: rid, status: 'active' }).lean();
    if (!restaurant || !(await Table.exists({ restaurantId: rid, number: table }))) return bad(res, 'This table was not found', 404);
    res.locals.pub = { rid, table, restaurant };
    next();
  } catch (e) { next(e); }
});
const ctx = (res: any) => res.locals.pub as { rid: string; table: number; restaurant: any };
const activeOrder = (rid: string, table: number) => Order.findOne({ restaurantId: rid, tableNumber: table, status: ACTIVE }).sort({ createdAt: -1 });

// Menu + the table's current order (used for live status polling too).
publicRouter.get('/:rid/tables/:table', async (_req, res, next) => {
  try {
    const { rid, table, restaurant } = ctx(res);
    const [categories, items, order] = await Promise.all([
      Category.find({ restaurantId: rid }).sort({ sortOrder: 1, name: 1 }).lean(),
      MenuItem.find({ restaurantId: rid, available: true }).sort({ name: 1 }).lean(),
      activeOrder(rid, table).then(o => o?.toObject() ?? null)
    ]);
    res.json({
      restaurant: { name: restaurant.name, branding: planKey(restaurant.plan) === 'free' }, table,
      categories: categories.map(c => ({ id: String(c._id), name: c.name })),
      items: items.map(i => ({ id: String(i._id), categoryId: String(i.categoryId), name: i.name, description: i.description ?? '', price: i.price, vegetarian: i.vegetarian ?? true, imageUrl: i.imageUrl ?? '' })),
      order: order ? orderOut(order) : null,
      payments: { online: onlinePaymentEnabled(), test: testMode() }
    });
  } catch (e) { next(e); }
});

publicRouter.post('/:rid/tables/:table/orders', async (req, res, next) => {
  const p = z.object({ note: z.string().trim().max(300).optional(),
    items: z.array(z.object({ itemId: z.string(), qty: z.number().int().min(1).max(20) })).min(1).max(40) }).safeParse(req.body);
  if (!p.success) return bad(res, 'Add at least one item');
  try {
    const { rid, table } = ctx(res);
    res.status(201).json(orderOut(await placeOrder({ restaurantId: rid, tableNumber: table, lines: p.data.items, note: p.data.note ?? '', source: 'qr' })));
  } catch (e) { if (e instanceof HttpError) return bad(res, e.message, e.status); next(e); }
});

// Pay AFTER the meal: only a served, unpaid order can be paid online.
publicRouter.post('/:rid/tables/:table/pay/create', async (_req, res, next) => {
  try {
    if (!onlinePaymentEnabled()) return bad(res, 'Online payment is not available here. Please pay at the counter.', 503);
    const { rid, table } = ctx(res);
    const order = await activeOrder(rid, table);
    if (!order) return bad(res, 'There is no open bill for this table', 404);
    if (order.status !== 'Served') return bad(res, 'You can pay once your food has been served');
    if (order.paymentStatus === 'Paid') return bad(res, 'This bill is already paid', 409);
    const amount = Math.round(totalOf(order) * 100);
    const gateway = await createGatewayOrder(amount, `kp_${order.seq ?? order.id}`);
    order.gatewayOrderId = gateway.id; order.gatewayAmount = amount;
    await order.save();
    res.json({ gatewayOrderId: gateway.id, amount, currency: 'INR', keyId: gateway.keyId, test: gateway.test, orderRef: order.seq ?? null });
  } catch (e) { next(e); }
});

publicRouter.post('/:rid/tables/:table/pay/verify', async (req, res, next) => {
  const p = z.object({ razorpay_order_id: z.string().min(5).max(80), razorpay_payment_id: z.string().min(5).max(80), razorpay_signature: z.string().min(5).max(200) }).safeParse(req.body);
  if (!p.success) return bad(res, 'Invalid payment response');
  try {
    const { rid, table } = ctx(res);
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = p.data;
    if (!signatureValid(orderId, paymentId, signature)) return bad(res, 'Payment could not be verified', 400);
    // The gateway order must be the one created for THIS table's bill, at the bill's current amount.
    const order = await Order.findOneAndUpdate(
      { restaurantId: rid, tableNumber: table, status: 'Served', paymentStatus: 'Unpaid', gatewayOrderId: orderId },
      { paymentStatus: 'Paid', paymentMethod: 'Online', paidAt: new Date(), status: 'Completed', gatewayPaymentId: paymentId }, { new: true });
    if (!order) return bad(res, 'This payment does not match an open bill. If money was deducted, show the payment ID to the staff.', 409);
    if (Math.round(totalOf(order) * 100) !== order.gatewayAmount) return bad(res, 'The bill changed during payment. Please ask the staff.', 409);
    res.json({ ok: true, order: orderOut(order.toObject()) });
  } catch (e) { next(e); }
});
