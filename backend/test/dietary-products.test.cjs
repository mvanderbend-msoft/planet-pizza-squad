const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const express = require('express');

process.env.DB_PATH = ':memory:';
const { db, migrate } = require('../dist/db');
const { seedIfEmpty } = require('../dist/db/seed');
const { productsRouter } = require('../dist/routes/products');
const { createDailyPizzaRouter } = require('../dist/routes/daily-pizza');

after(() => db.close());

const vegetarianSkus = ['PZ-LGV', 'PZ-NEBULA', 'PZ-ROSWELL'];

function storedTags(connection) {
  return connection.prepare(`
    SELECT p.sku, t.tag FROM products p
    JOIN product_dietary_tags t ON t.product_id = p.id ORDER BY p.sku, t.tag
  `).all().map(row => [row.sku, row.tag]);
}

test('fresh seed and legacy upgrade backfill exactly the verified SKUs without replacing data', () => {
  const fresh = new DatabaseSync(':memory:');
  const legacy = new DatabaseSync(':memory:');
  try {
    migrate(fresh);
    seedIfEmpty(fresh);
    const catalog = fresh.prepare('SELECT * FROM products ORDER BY id').all();
    assert.equal(catalog.length, 14);
    assert.deepEqual(storedTags(fresh), vegetarianSkus.map(sku => [sku, 'vegetarian']));

    // Pre-feature schema and paid/selection snapshots exist before the migration runs.
    legacy.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL, description TEXT NOT NULL, price_cents INTEGER NOT NULL,
        category TEXT NOT NULL CHECK (category IN ('pizza', 'merch')),
        image_url TEXT NOT NULL, stock INTEGER NOT NULL DEFAULT 100
      );
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL DEFAULT (datetime('now')),
        customer_name TEXT NOT NULL, customer_email TEXT NOT NULL, shipping_address TEXT NOT NULL,
        total_cents INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'paid'
      );
      CREATE TABLE order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id INTEGER NOT NULL REFERENCES products(id), quantity INTEGER NOT NULL,
        unit_price_cents INTEGER NOT NULL, name_snapshot TEXT NOT NULL
      );
      CREATE TABLE daily_pizza_selections (
        valid_date TEXT PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id)
      );
    `);
    const insert = legacy.prepare(`
      INSERT INTO products VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const product of catalog) {
      insert.run(product.id + 100, product.sku, product.name, `Preserved ${product.description}`,
        product.price_cents + 37, product.category, product.image_url, 7);
    }
    insert.run(999, 'CUSTOM-UNKNOWN', 'Unknown recipe', 'Keep me', 2345, 'pizza', '/x.svg', 3);
    legacy.exec(`
      INSERT INTO orders VALUES (41, '2026-01-02 03:04:05', 'Test', 'test@example.com', 'Test', 2025, 'paid');
      INSERT INTO order_items VALUES (42, 41, 101, 3, 675, 'Paid name');
      INSERT INTO daily_pizza_selections VALUES ('2026-01-02', 103);
    `);
    const tables = ['products', 'orders', 'order_items', 'daily_pizza_selections'];
    const snapshot = () => tables.map(table =>
      legacy.prepare(`SELECT * FROM ${table} ORDER BY 1`).all());
    const before = snapshot();

    for (let pass = 0; pass < 2; pass++) {
      migrate(legacy);
      seedIfEmpty(legacy);
      assert.deepEqual(storedTags(legacy), storedTags(fresh));
      assert.deepEqual(snapshot(), before);
    }
    // Unrelated persisted tags survive reruns; uniqueness, allowed values and FK stay enforced.
    legacy.prepare('INSERT INTO product_dietary_tags VALUES (?, ?)').run(999, 'spicy');
    migrate(legacy);
    seedIfEmpty(legacy);
    assert.equal(legacy.prepare('SELECT tag FROM product_dietary_tags WHERE product_id = 999').get().tag, 'spicy');
    assert.throws(() => legacy.prepare('INSERT INTO product_dietary_tags VALUES (?, ?)').run(999, 'spicy'), /UNIQUE/);
    assert.throws(() => legacy.prepare('INSERT INTO product_dietary_tags VALUES (?, ?)').run(999, 'unknown'), /CHECK/);
    assert.throws(() => legacy.prepare('INSERT INTO product_dietary_tags VALUES (?, ?)').run(9999, 'spicy'), /FOREIGN KEY/);
    assert.deepEqual(snapshot(), before);

    const freshBefore = fresh.prepare('SELECT * FROM products ORDER BY id').all();
    migrate(fresh);
    seedIfEmpty(fresh);
    assert.deepEqual(fresh.prepare('SELECT * FROM products ORDER BY id').all(), freshBefore);
    assert.deepEqual(storedTags(fresh), vegetarianSkus.map(sku => [sku, 'vegetarian']));
  } finally {
    fresh.close();
    legacy.close();
  }
});

test('product HTTP contract shares arrays, applies AND/category filters and rejects malformed tags', async t => {
  migrate();
  seedIfEmpty();
  const insert = db.prepare(`
    INSERT INTO products (sku, name, description, price_cents, category, image_url)
    VALUES (?, ?, 'Synthetic test-only recipe', 1001, 'pizza', '/test.svg')
  `);
  const addTags = db.prepare('INSERT INTO product_dietary_tags VALUES (?, ?)');
  function fixture(sku, tags) {
    const id = Number(insert.run(sku, sku).lastInsertRowid);
    for (const tag of tags) addTags.run(id, tag);
    return id;
  }
  const allTags = fixture('TEST-VERIFIED-VEGAN-HOT', ['spicy', 'vegan', 'vegetarian']);
  const veggieHot = fixture('TEST-DAIRY-HOT', ['spicy', 'vegetarian']);
  fixture('TEST-MEAT-HOT', ['spicy']);
  const app = express();
  app.use('/api/products', productsRouter);
  app.use('/api/pizza-of-the-day', createDailyPizzaRouter(db, () => new Date('2026-12-03T12:00:00Z')));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function get(path, status = 200) {
    const response = await fetch(`${base}${path}`);
    assert.equal(response.status, status, path);
    assert.match(response.headers.get('content-type'), /application\/json/);
    return response.json();
  }

  const catalog = await get('/products');
  assert.deepEqual(catalog.map(p => p.id), catalog.map(p => p.id).sort((a, b) => a - b));
  for (const product of catalog) {
    const expected = product.id === allTags ? ['vegetarian', 'vegan', 'spicy']
      : product.id === veggieHot ? ['vegetarian', 'spicy']
      : product.sku === 'TEST-MEAT-HOT' ? ['spicy']
      : vegetarianSkus.includes(product.sku) ? ['vegetarian'] : [];
    assert.deepEqual(product.dietary_tags, expected, product.sku);
    assert.deepEqual(await get(`/products/${product.id}`), product);
  }
  const promotion = await get('/pizza-of-the-day');
  assert.deepEqual(promotion.product, catalog.find(product => product.id === promotion.product.id));
  assert.equal(promotion.original_price_cents, promotion.product.price_cents);
  assert.equal(promotion.discounted_price_cents, Math.floor((promotion.product.price_cents * 80 + 50) / 100));
  assert.deepEqual(await get('/products?tags='), catalog);
  assert.deepEqual(await get('/products?unrelated=kept'), catalog);

  for (const query of [
    'tags=vegetarian,spicy',
    'category=pizza&tags=spicy,vegetarian,spicy',
    'tags=vegetarian%2Cspicy',
  ]) {
    const matches = await get(`/products?${query}`);
    assert.deepEqual(matches.map(product => product.id), [allTags, veggieHot], query);
    assert.deepEqual(matches, catalog.filter(product => [allTags, veggieHot].includes(product.id)));
  }
  assert.deepEqual((await get('/products?tags=spicy,vegan,vegetarian')).map(p => p.id), [allTags]);
  assert.deepEqual(await get('/products?category=merch&tags=vegetarian'), []);
  assert.deepEqual(await get('/products?category=merch&tags='), catalog.filter(p => p.category === 'merch'));
  assert.deepEqual(await get('/products?category=pizza'), catalog.filter(p => p.category === 'pizza'));
  // Remove only synthetic verified vegan evidence to exercise a valid zero-match filter.
  db.prepare("DELETE FROM product_dietary_tags WHERE tag = 'vegan'").run();
  assert.deepEqual(await get('/products?tags=vegan'), []);

  for (const query of [
    'tags=unknown', 'tags=Vegetarian', 'tags=%20vegetarian', 'tags=vegetarian%20',
    'tags=vegetarian,', 'tags=,', 'tags=vegetarian,,spicy',
    'tags=vegetarian&tags=spicy', 'tags=&tags=', 'tags[]=vegetarian',
    'tags[0]=vegetarian', 'tags[name]=vegan', 'tags=vegetarian&tags[x]=spicy',
    'tags[__proto__]=vegetarian', 'tags[constructor][prototype]=vegan',
    'tags=%27%20OR%201%3D1--',
  ]) {
    const error = await get(`/products?${query}`, 400);
    for (const word of ['tags', 'vegetarian', 'vegan', 'spicy']) {
      assert.match(error.error, new RegExp(word), query);
    }
  }
  const invalidCategory = await get('/products?category=invalid&tags=vegetarian', 400);
  assert.equal(invalidCategory.error, 'Invalid query');
  assert.ok(invalidCategory.details.fieldErrors.category);
});
