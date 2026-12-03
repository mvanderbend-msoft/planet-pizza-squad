import { Router } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { db } from '../db';
import { DIETARY_TAGS, ProductRow, withDietaryTags } from '../services/products';
import { createProductRatingsRouter } from './product-ratings';

const querySchema = z.object({
  category: z.enum(['pizza', 'merch']).optional(),
  q: z.string().trim().min(2).max(50).optional(),
  tags: z.string()
    .transform(value => value === '' ? [] : value.split(','))
    .pipe(z.array(z.enum(DIETARY_TAGS)))
    .transform(tags => [...new Set(tags)])
    .optional(),
});

export function createProductsRouter(connection: DatabaseSync): Router {
  // JavaScript casing handles non-ASCII text too; includes keeps SQL metacharacters literal.
  connection.function('product_search_contains', { deterministic: true }, (text, term) =>
    typeof text === 'string' && typeof term === 'string'
      && text.toLowerCase().includes(term) ? 1 : 0);
  const productsRouter = Router();
  productsRouter.use('/:id/ratings', createProductRatingsRouter(connection));

  productsRouter.get('/', (req, res) => {
    // Read raw keys/values too: parsers may discard structured keys or truncate parameters.
    const queryStart = req.originalUrl.indexOf('?');
    const rawQuery = new URLSearchParams(queryStart < 0 ? '' : req.originalUrl.slice(queryStart + 1));
    const parsed = querySchema.safeParse({ ...req.query, q: rawQuery.get('q') ?? undefined });
    const structuredSearch = [...rawQuery.keys()].some(key => key.startsWith('q['));
    if (structuredSearch || rawQuery.getAll('q').length > 1
        || (!parsed.success && parsed.error.flatten().fieldErrors.q)) {
      return res.status(400).json({
        error: 'Invalid q: use one search string of 2-50 characters after trimming',
      });
    }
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
    const { category, q, tags = [] } = parsed.data;
    const conditions: string[] = [];
    const values: string[] = [];
    if (category) {
      conditions.push('category = ?');
      values.push(category);
    }
    if (q !== undefined) {
      conditions.push('(product_search_contains(name, ?) = 1 OR product_search_contains(description, ?) = 1)');
      values.push(q.toLowerCase(), q.toLowerCase());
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
    const rows = connection.prepare(`SELECT * FROM products ${where} ORDER BY id`).all(...values) as ProductRow[];
    res.json(rows.map(row => withDietaryTags(connection, row)));
  });

  productsRouter.get('/:id', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid id' });
    }
    const row = connection.prepare('SELECT * FROM products WHERE id = ?').get(id) as ProductRow | undefined;
    if (!row) return res.status(404).json({ error: 'Product not found' });
    res.json(withDietaryTags(connection, row));
  });
  return productsRouter;
}

export const productsRouter = createProductsRouter(db);
