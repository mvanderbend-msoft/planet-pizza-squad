import { Router, json, ErrorRequestHandler } from 'express';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { Rating, RATING_COLUMNS, ratingSummary } from '../services/ratings';

const ratingSchema = z.object({
  stars: z.number({ required_error: 'Stars must be an integer from 1 to 5' })
    .finite().int('Stars must be an integer from 1 to 5')
    .min(1, 'Stars must be from 1 to 5').max(5, 'Stars must be from 1 to 5'),
  display_name: z.string().trim().max(40, 'Display name must be at most 40 characters')
    .refine(value => !value.includes('\u0000'), 'Display name must not contain null characters').optional(),
  comment: z.string().trim().max(280, 'Comment must be at most 280 characters')
    .refine(value => !value.includes('\u0000'), 'Comment must not contain null characters').optional(),
});

export function createProductRatingsRouter(connection: DatabaseSync): Router {
  const router = Router({ mergeParams: true });
  const invalidJson: ErrorRequestHandler = (error, _req, res, next) => {
    if (error?.type !== 'entity.parse.failed') return next(error);
    res.status(400).json({
      error: 'Invalid rating',
      details: { formErrors: ['Invalid JSON body'], fieldErrors: {} },
    });
  };
  router.use(json(), invalidJson);

  router.route('/').all((req, res, next) => {
    const id = Number((req.params as { id?: string }).id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Invalid id' });
    }
    try {
      const row = connection.prepare('SELECT category FROM products WHERE id = ?')
        .get(id) as { category: string } | undefined;
      if (!row) return res.status(404).json({ error: 'Product not found' });
      if (row.category !== 'pizza') return res.status(400).json({ error: 'Only pizzas can be rated' });
      res.locals.productId = id;
      next();
    } catch {
      res.status(500).json({ error: 'Ratings request failed' });
    }
  }).get((_req, res) => {
    try {
      const id = res.locals.productId as number;
      // Keep the window and full summary on one SQLite snapshot.
      connection.exec('BEGIN');
      try {
        const ratings = connection.prepare(`
          SELECT ${RATING_COLUMNS} FROM product_ratings
          WHERE product_id = ? ORDER BY created_at DESC, id DESC LIMIT 20
        `).all(id) as Rating[];
        const summary = ratingSummary(connection, id);
        connection.exec('COMMIT');
        res.json({ ratings, ...summary });
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    } catch {
      res.status(500).json({ error: 'Ratings request failed' });
    }
  }).post((req, res) => {
    const parsed = ratingSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid rating', details: parsed.error.flatten() });
    }
    try {
      const id = res.locals.productId as number;
      const { stars, display_name, comment } = parsed.data;
      connection.exec('BEGIN IMMEDIATE');
      try {
        const result = connection.prepare(`
          INSERT INTO product_ratings (product_id, stars, display_name, comment, created_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(id, stars, display_name || 'Anonymous', comment || null, new Date().toISOString());
        const rating = connection.prepare(`
          SELECT ${RATING_COLUMNS} FROM product_ratings WHERE id = ?
        `).get(result.lastInsertRowid) as Rating;
        const summary = ratingSummary(connection, id);
        connection.exec('COMMIT');
        res.status(201).json({ rating, ...summary });
      } catch (error) {
        connection.exec('ROLLBACK');
        throw error;
      }
    } catch {
      res.status(500).json({ error: 'Ratings request failed' });
    }
  });

  return router;
}
