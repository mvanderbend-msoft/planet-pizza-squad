import { DatabaseSync } from 'node:sqlite';

export type Rating = {
  id: number;
  product_id: number;
  stars: number;
  display_name: string;
  comment: string | null;
  created_at: string;
};

export type RatingSummary = { rating_average: number | null; rating_count: number };

export const RATING_COLUMNS = 'id, product_id, stars, display_name, comment, created_at';

export function ratingSummary(connection: DatabaseSync, productId: number): RatingSummary {
  return connection.prepare(`
    SELECT ROUND(AVG(stars), 1) AS rating_average, COUNT(*) AS rating_count
    FROM product_ratings WHERE product_id = ?
  `).get(productId) as RatingSummary;
}
