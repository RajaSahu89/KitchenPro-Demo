import mongoose from 'mongoose';
import { MenuItem, Order, Restaurant, Table, Waiter } from '../models.js';

export const TAX_RATE = 0.05;
export const round2 = (n: number) => Math.round(n * 100) / 100;
type Line = { price?: number | null; qty?: number | null };
export const subtotalOf = (o: { items: Iterable<Line> | ArrayLike<Line> }) => Array.from(o.items as ArrayLike<Line>).reduce((a, i) => a + (i.price ?? 0) * (i.qty ?? 0), 0);
export const totalOf = (o: { items: Iterable<Line> | ArrayLike<Line> }) => round2(subtotalOf(o) * (1 + TAX_RATE));
export const ACTIVE = { $nin: ['Completed', 'Cancelled'] };

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

// One active order per table: new items are added to it (and sent back to the kitchen), like the original prototype.
export async function placeOrder(input: {
  restaurantId: string; tableNumber: number; lines: { itemId: string; qty: number }[]; note: string; source: 'staff' | 'qr';
}) {
  const { restaurantId, tableNumber, lines, note, source } = input;
  if (!(await Table.exists({ restaurantId, number: tableNumber }))) throw new HttpError(400, 'Unknown table');
  const ids = lines.map(l => l.itemId).filter(id => mongoose.isValidObjectId(id));
  const menu = await MenuItem.find({ restaurantId, _id: { $in: ids }, available: true }).lean();
  const items = lines.flatMap(l => {
    const m = menu.find(x => String(x._id) === l.itemId);
    return m ? [{ name: m.name, price: m.price, qty: l.qty, note }] : [];
  });
  if (!items.length) throw new HttpError(400, 'Selected items are not available');

  const active = await Order.findOne({ restaurantId, tableNumber, status: ACTIVE }).sort({ createdAt: -1 });
  if (active) {
    active.items.push(...items as never[]);
    if (['Ready', 'Served'].includes(active.status)) active.status = 'New';
    if (note) active.note = note;
    // The bill changed, so any half-finished online payment for the old amount is void.
    active.gatewayOrderId = ''; active.gatewayAmount = 0;
    await active.save();
    return active.toObject();
  }
  const counter = await Restaurant.findByIdAndUpdate(restaurantId, { $inc: { orderSeq: 1 } }, { new: true }).select('orderSeq').lean();
  const waiter = await Waiter.findOne({ restaurantId, table: tableNumber }).lean();
  const created = await Order.create({
    restaurantId, tableNumber, items, note, source, seq: counter?.orderSeq ?? 1, waiter: waiter?.name ?? ''
  });
  return created.toObject();
}

export const orderOut = (o: any) => ({
  id: String(o._id), seq: o.seq ?? null, tableNumber: o.tableNumber, items: o.items.map((i: any) => ({ name: i.name, price: i.price, qty: i.qty, note: i.note ?? '' })),
  note: o.note ?? '', status: o.status, createdAt: o.createdAt, waiter: o.waiter ?? '', source: o.source ?? 'staff', demo: Boolean(o.demo),
  paymentStatus: o.paymentStatus ?? 'Unpaid', paymentMethod: o.paymentMethod ?? null, paidAt: o.paidAt ?? null,
  subtotal: round2(subtotalOf(o)), total: totalOf(o)
});
