import { DatabaseSync } from 'node:sqlite';
import fs from 'fs';
import path from 'path';

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', '..', 'data', 'app.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

export function migrate(connection: DatabaseSync = db): void {
  connection.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      price_cents INTEGER NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('pizza', 'merch')),
      image_url TEXT NOT NULL,
      stock INTEGER NOT NULL DEFAULT 100
    );

    CREATE TABLE IF NOT EXISTS product_dietary_tags (
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      tag TEXT NOT NULL CHECK (tag IN ('vegetarian', 'vegan', 'spicy')),
      PRIMARY KEY (product_id, tag)
    );

    CREATE TABLE IF NOT EXISTS product_ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id),
      stars INTEGER NOT NULL CHECK (typeof(stars) = 'integer' AND stars BETWEEN 1 AND 5),
      display_name TEXT NOT NULL CHECK (
        length(display_name) BETWEEN 1 AND 40 AND display_name = trim(display_name)
      ),
      comment TEXT CHECK (comment IS NULL OR length(comment) <= 280),
      created_at TEXT NOT NULL,
      seed_key TEXT UNIQUE
    );

    CREATE INDEX IF NOT EXISTS product_ratings_recent
      ON product_ratings(product_id, created_at DESC, id DESC);

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      customer_name TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      total_cents INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'paid'
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id),
      quantity INTEGER NOT NULL,
      unit_price_cents INTEGER NOT NULL,
      name_snapshot TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS order_tracking_steps (
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('received', 'preparing', 'baking', 'out_for_delivery', 'delivered')),
      reached_at TEXT NOT NULL,
      PRIMARY KEY (order_id, status)
    );

    CREATE TABLE IF NOT EXISTS daily_pizza_selections (
      valid_date TEXT PRIMARY KEY,
      product_id INTEGER NOT NULL REFERENCES products(id)
    );
  `);
}
