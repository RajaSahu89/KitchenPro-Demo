import { Router } from 'express';
import type { Response } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Category, MenuItem, Restaurant } from '../models.js';
import { PLAN_RULES, planKey } from '../services/plans.js';
import { requireRole } from '../middleware/auth.js';

// Mounted at /api/menu behind requireAuth. Every query is filtered by the signed-in user's restaurantId,
// so one restaurant can never read or change another restaurant's menu.
export const menuRouter = Router();
const canEdit = requireRole('owner', 'manager');
const restaurantOf = (res: Response) => (res.locals.auth as { restaurantId: string }).restaurantId;
const isId = (value: string) => mongoose.isValidObjectId(value);

const categoryFields = {
  name: z.string().trim().min(1).max(60),
  sortOrder: z.number().int().min(0).max(10000)
};
const createCategorySchema = z.object({ name: categoryFields.name, sortOrder: categoryFields.sortOrder.optional() });
const updateCategorySchema = z.object({ name: categoryFields.name.optional(), sortOrder: categoryFields.sortOrder.optional() });

const imageUrl = z.string().trim().max(500).refine(v => v === '' || /^https?:\/\//i.test(v), 'Image must be an http(s) link');
const itemFields = {
  categoryId: z.string().refine(isId, 'Invalid category'),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(500),
  price: z.number().min(0).max(100000),
  vegetarian: z.boolean(),
  available: z.boolean(),
  imageUrl
};
const createItemSchema = z.object({
  categoryId: itemFields.categoryId, name: itemFields.name, price: itemFields.price,
  description: itemFields.description.optional(), vegetarian: itemFields.vegetarian.optional(),
  available: itemFields.available.optional(), imageUrl: itemFields.imageUrl.optional()
});
const updateItemSchema = z.object({
  categoryId: itemFields.categoryId.optional(), name: itemFields.name.optional(), price: itemFields.price.optional(),
  description: itemFields.description.optional(), vegetarian: itemFields.vegetarian.optional(),
  available: itemFields.available.optional(), imageUrl: itemFields.imageUrl.optional()
});

const round2 = (n: number) => Math.round(n * 100) / 100;
const isDuplicate = (error: unknown) => (error as { code?: number })?.code === 11000;

type RawCategory = { _id: unknown; name: string; sortOrder: number };
type RawItem = {
  _id: unknown; categoryId: unknown; name: string; description?: string; price: number;
  vegetarian?: boolean; available?: boolean; imageUrl?: string;
};
const categoryJson = (c: RawCategory) => ({ id: String(c._id), name: c.name, sortOrder: c.sortOrder });
const itemJson = (i: RawItem) => ({
  id: String(i._id), categoryId: String(i.categoryId), name: i.name, description: i.description ?? '',
  price: i.price, vegetarian: i.vegetarian ?? true, available: i.available ?? true, imageUrl: i.imageUrl ?? ''
});

// Anyone signed in to the restaurant (owner, manager, waiter, kitchen) can read the menu.
menuRouter.get('/', async (_req, res, next) => {
  try {
    const restaurantId = restaurantOf(res);
    const [categories, items] = await Promise.all([
      Category.find({ restaurantId }).sort({ sortOrder: 1, name: 1 }).lean<RawCategory[]>(),
      MenuItem.find({ restaurantId }).sort({ name: 1 }).lean<RawItem[]>()
    ]);
    res.json({ categories: categories.map(categoryJson), items: items.map(itemJson) });
  } catch (error) { next(error); }
});

menuRouter.post('/categories', canEdit, async (req, res, next) => {
  const parsed = createCategorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Category name is required (max 60 characters)' });
  try {
    const restaurantId = restaurantOf(res);
    const sortOrder = parsed.data.sortOrder ?? await Category.countDocuments({ restaurantId });
    const created = await Category.create({ restaurantId, name: parsed.data.name, sortOrder });
    res.status(201).json(categoryJson(created.toObject() as RawCategory));
  } catch (error) {
    if (isDuplicate(error)) return res.status(409).json({ error: 'A category with this name already exists' });
    next(error);
  }
});

menuRouter.patch('/categories/:id', canEdit, async (req, res, next) => {
  const id = String(req.params.id);
  if (!isId(id)) return res.status(404).json({ error: 'Category not found' });
  const parsed = updateCategorySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid category details' });
  try {
    const updated = await Category.findOneAndUpdate(
      { _id: id, restaurantId: restaurantOf(res) }, { $set: parsed.data }, { new: true }
    ).lean<RawCategory | null>();
    if (!updated) return res.status(404).json({ error: 'Category not found' });
    res.json(categoryJson(updated));
  } catch (error) {
    if (isDuplicate(error)) return res.status(409).json({ error: 'A category with this name already exists' });
    next(error);
  }
});

menuRouter.delete('/categories/:id', canEdit, async (req, res, next) => {
  const id = String(req.params.id);
  if (!isId(id)) return res.status(404).json({ error: 'Category not found' });
  try {
    const restaurantId = restaurantOf(res);
    if (await MenuItem.exists({ restaurantId, categoryId: id })) {
      return res.status(409).json({ error: 'This category still has items. Move or delete them first.' });
    }
    const result = await Category.deleteOne({ _id: id, restaurantId });
    if (!result.deletedCount) return res.status(404).json({ error: 'Category not found' });
    res.status(204).end();
  } catch (error) { next(error); }
});

menuRouter.post('/items', canEdit, async (req, res, next) => {
  const parsed = createItemSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Check the item details: name, price (0 or more) and category are required' });
  }
  try {
    // Free plan allows 15 products (original KitchenPro rule).
    const plan = planKey((await Restaurant.findById(restaurantOf(res)).select('plan').lean())?.plan);
    if (await MenuItem.countDocuments({ restaurantId: restaurantOf(res) }) >= PLAN_RULES[plan].products) {
      return res.status(403).json({ error: 'Free plan allows 15 products. Upgrade for unlimited.' });
    }
    const restaurantId = restaurantOf(res);
    if (!await Category.exists({ _id: parsed.data.categoryId, restaurantId })) {
      return res.status(400).json({ error: 'Choose a valid category' });
    }
    const created = await MenuItem.create({ ...parsed.data, price: round2(parsed.data.price), restaurantId });
    res.status(201).json(itemJson(created.toObject() as RawItem));
  } catch (error) { next(error); }
});

menuRouter.patch('/items/:id', canEdit, async (req, res, next) => {
  const id = String(req.params.id);
  if (!isId(id)) return res.status(404).json({ error: 'Item not found' });
  const parsed = updateItemSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid item details' });
  try {
    const restaurantId = restaurantOf(res);
    const changes: Record<string, unknown> = { ...parsed.data };
    if (parsed.data.price !== undefined) changes.price = round2(parsed.data.price);
    if (parsed.data.categoryId && !await Category.exists({ _id: parsed.data.categoryId, restaurantId })) {
      return res.status(400).json({ error: 'Choose a valid category' });
    }
    const updated = await MenuItem.findOneAndUpdate(
      { _id: id, restaurantId }, { $set: changes }, { new: true }
    ).lean<RawItem | null>();
    if (!updated) return res.status(404).json({ error: 'Item not found' });
    res.json(itemJson(updated));
  } catch (error) { next(error); }
});

menuRouter.delete('/items/:id', canEdit, async (req, res, next) => {
  const id = String(req.params.id);
  if (!isId(id)) return res.status(404).json({ error: 'Item not found' });
  try {
    const result = await MenuItem.deleteOne({ _id: id, restaurantId: restaurantOf(res) });
    if (!result.deletedCount) return res.status(404).json({ error: 'Item not found' });
    res.status(204).end();
  } catch (error) { next(error); }
});
