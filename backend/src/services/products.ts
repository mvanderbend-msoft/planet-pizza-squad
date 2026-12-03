import { DatabaseSync } from 'node:sqlite';
import { ratingSummary, RatingSummary } from './ratings';

export const DIETARY_TAGS = ['vegetarian', 'vegan', 'spicy'] as const;
export type DietaryTag = typeof DIETARY_TAGS[number];

export type ProductRow = {
  id: number;
  sku: string;
  name: string;
  description: string;
  price_cents: number;
  category: 'pizza' | 'merch';
  image_url: string;
  stock: number;
};

export type Product = ProductRow & RatingSummary & { dietary_tags: DietaryTag[] };

export function withDietaryTags(connection: DatabaseSync, product: ProductRow): Product {
  const stored = product.category === 'pizza'
    ? connection.prepare('SELECT tag FROM product_dietary_tags WHERE product_id = ?')
      .all(product.id) as Array<{ tag: DietaryTag }>
    : [];
  return {
    ...product,
    dietary_tags: DIETARY_TAGS.filter(tag => stored.some(row => row.tag === tag)),
    ...(product.category === 'pizza'
      ? ratingSummary(connection, product.id)
      : { rating_average: null, rating_count: 0 }),
  };
}
