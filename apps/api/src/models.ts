import mongoose, { Schema } from 'mongoose';

const restaurantSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  slug: { type: String, required: true, unique: true, lowercase: true, index: true },
  status: { type: String, enum: ['active','suspended'], default: 'active' },
  plan: { type: String, enum: ['free','starter','business','premium','professional','enterprise'], default: 'free' },
  yearly: { type: Boolean, default: false },
  // Onboarding profile (business type, cuisines, contact info)
  onboarded: { type: Boolean, default: false },
  businessType: { type: String, default: '', maxlength: 40 },
  cuisines: { type: [String], default: [] },
  ownerName: { type: String, default: '', maxlength: 100 },
  phone: { type: String, default: '', maxlength: 30 },
  city: { type: String, default: '', maxlength: 80 },
  address: { type: String, default: '', maxlength: 200 },
  hours: { type: String, default: '', maxlength: 80 },
  orderSeq: { type: Number, default: 0 }
}, { timestamps: true });

const userSchema = new Schema({
  restaurantId: { type: Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true, unique: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['owner','manager','waiter','kitchen'], default: 'owner' },
  active: { type: Boolean, default: true },
  emailVerifiedAt: { type: Date, default: null },
  emailVerificationTokenHash: { type: String, select: false },
  emailVerificationExpiresAt: { type: Date, select: false },
  passwordResetTokenHash: { type: String, select: false },
  passwordResetExpiresAt: { type: Date, select: false }
}, { timestamps: true });

export const Restaurant = mongoose.model('Restaurant', restaurantSchema);
export const User = mongoose.model('User', userSchema);

// ---- Menu (Phase 2): every document is scoped to one restaurant via restaurantId ----
const categorySchema = new Schema({
  restaurantId: { type: Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  sortOrder: { type: Number, default: 0 }
}, { timestamps: true });
categorySchema.index({ restaurantId: 1, name: 1 }, { unique: true });

const menuItemSchema = new Schema({
  restaurantId: { type: Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true },
  categoryId: { type: Schema.Types.ObjectId, ref: 'Category', required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, default: '', trim: true, maxlength: 500 },
  price: { type: Number, required: true, min: 0, max: 100000 },
  vegetarian: { type: Boolean, default: true },
  available: { type: Boolean, default: true },
  imageUrl: { type: String, default: '', trim: true, maxlength: 500 }
}, { timestamps: true });

export const Category = mongoose.model('Category', categorySchema);
export const MenuItem = mongoose.model('MenuItem', menuItemSchema);

// ---- Operations (Phase 3): tables + orders ----
export const ORDER_FLOW = ['New', 'Accepted', 'Preparing', 'Ready', 'Served', 'Completed', 'Cancelled'] as const;
const rid = { type: Schema.Types.ObjectId, ref: 'Restaurant', required: true, index: true };
const tableSchema = new Schema({
  restaurantId: rid,
  number: { type: Number, required: true, min: 1, max: 999 },
  seats: { type: Number, default: 4, min: 1, max: 50 }
}, { timestamps: true });
tableSchema.index({ restaurantId: 1, number: 1 }, { unique: true });
const orderSchema = new Schema({
  restaurantId: rid,
  tableNumber: { type: Number, required: true },
  seq: { type: Number },
  items: [{ name: String, price: Number, qty: Number, note: { type: String, default: '' } }],
  note: { type: String, default: '', maxlength: 300 },
  status: { type: String, enum: ORDER_FLOW, default: 'New' },
  waiter: { type: String, default: '' },
  source: { type: String, enum: ['staff', 'qr', 'demo'], default: 'staff' },
  demo: { type: Boolean, default: false },
  paymentStatus: { type: String, enum: ['Unpaid', 'Paid'], default: 'Unpaid' },
  paymentMethod: { type: String, enum: ['Cash', 'UPI', 'Card', 'Online'], default: undefined },
  paidAt: { type: Date },
  gatewayOrderId: { type: String, default: '' },
  gatewayAmount: { type: Number, default: 0 },
  gatewayPaymentId: { type: String, default: '' }
}, { timestamps: true });
orderSchema.index({ restaurantId: 1, createdAt: -1 });
export const Table = mongoose.model('Table', tableSchema);
export const Order = mongoose.model('Order', orderSchema);

// Waiters are simple staff records (name + assigned table); the limit depends on the plan.
const waiterSchema = new Schema({
  restaurantId: rid,
  name: { type: String, required: true, trim: true, maxlength: 60 },
  table: { type: Number, min: 1, max: 999 }
}, { timestamps: true });
export const Waiter = mongoose.model('Waiter', waiterSchema);
