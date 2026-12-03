import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db';
import { DIETARY_TAGS, ProductRow, withDietaryTags } from '../services/products';

export const productsRouter = Router();

const querySchema = z.object({
  category: z.enum(['pizza', 'merch']).optional(),
  tags: z.string()
    .transform(value => value === '' ? [] : value.split(','))
    .pipe(z.array(z.enum(DIETARY_TAGS)))
    .transform(tags => [...new Set(tags)])
    .optional(),
});

productsRouter.get('/', (req, res) => {
  const parsed = querySchema.safeParse(req.query);
  // Inspect raw keys too: query parsers may discard unsafe structured property names.
  const queryStart = req.originalUrl.indexOf('?');
  const rawQuery = new URLSearchParams(queryStart < 0 ? '' : req.originalUrl.slice(queryStart + 1));
  const structuredTags = [...rawQuery.keys()].some(key => key.startsWith('tags['));
  if (structuredTags || rawQuery.getAll('tags').length > 1
      || (!parsed.success && parsed.error.flatten().fieldErrors.tags)) {
    return res.status(400).json({
      error: `Invalid tags: use one comma-separated string of allowed values: ${DIETARY_TAGS.join(', ')}`,
    });
  }
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid query', details: parsed.error.flatten() });
  }
  const { category, tags = [] } = parsed.data;
  const conditions: string[] = [];
  const values: string[] = [];
  if (category) {
    conditions.push('category = ?');
    values.push(category);
  }
  if (tags.length) {
    conditions.push("category = 'pizza'");
    for (const tag of tags) {
      conditions.push(`EXISTS (
        SELECT 1 FROM product_dietary_tags t WHERE t.product_id = products.id AND t.tag = ?
      )`);
      values.push(tag);
    }
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = db.prepare(`SELECT * FROM products ${where} ORDER BY id`).all(...values) as ProductRow[];
  res.json(rows.map(row => withDietaryTags(db, row)));
});

productsRouter.get('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Invalid id' });
  }
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
  if (!row) return res.status(404).json({ error: 'Product not found' });
  res.json(withDietaryTags(db, row));
});
