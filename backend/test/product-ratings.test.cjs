const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');

process.env.DB_PATH = ':memory:';
const { db, migrate } = require('../dist/db');
const { seedIfEmpty } = require('../dist/db/seed');
const { createProductsRouter } = require('../dist/routes/products');
const { createDailyPizzaRouter } = require('../dist/routes/daily-pizza');
after(() => db.close());

async function fixture(t, { filename = ':memory:', populate = true } = {}) {
  const connection = new DatabaseSync(filename);
  connection.exec('PRAGMA foreign_keys = ON');
  migrate(connection);
  const insert = connection.prepare(`
    INSERT INTO products (sku, name, description, price_cents, category, image_url, stock)
    VALUES (?, ?, 'Test recipe', 1299, ?, '/test.svg', 17)
  `);
  if (populate) {
    insert.run('TEST-PIZZA', 'Pizza', 'pizza');
    insert.run('TEST-OTHER', 'Other pizza', 'pizza');
    insert.run('TEST-MERCH', 'Merch', 'merch');
    connection.exec("INSERT INTO product_dietary_tags VALUES (1, 'vegetarian'), (1, 'spicy')");
  }
  const app = express();
  // Match production parser ownership: products before the orders/global parser.
  app.use('/api/products', createProductsRouter(connection));
  app.use(express.json());
  app.use('/api/pizza-of-the-day',
    createDailyPizzaRouter(connection, () => new Date('2026-12-03T12:00:00Z')));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    connection.close();
  };
  t.after(close);
  const base = `http://127.0.0.1:${server.address().port}/api`;
  async function request(path, body, expected = body === undefined ? 200 : 201, raw = false) {
    const response = await fetch(`${base}${path}`, body === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: raw ? body : JSON.stringify(body),
    });
    assert.equal(response.status, expected, `${path}: ${JSON.stringify(body)}`);
    assert.match(response.headers.get('content-type'), /application\/json/);
    return response.json();
  }
  const count = () => connection.prepare('SELECT COUNT(*) AS n FROM product_ratings').get().n;
  return { connection, request, count, close };
}

test('HTTP-created ratings and catalog summaries survive closing and reopening an isolated database', async t => {
  const directory = fs.mkdtempSync(path.join(__dirname, '.ratings-restart-'));
  const filename = path.join(directory, 'ratings.db');
  let running;
  try {
    running = await fixture(t, { filename });
    const first = await running.request('/products/1/ratings', { stars: 1, comment: 'Persist me' });
    const second = await running.request('/products/1/ratings', { stars: 4, display_name: 'Customer' });
    const catalog = await running.request('/products');
    await running.close();
    running = await fixture(t, { filename, populate: false });
    assert.deepEqual(await running.request('/products/1/ratings'), {
      ratings: [second.rating, first.rating], rating_average: 2.5, rating_count: 2,
    });
    assert.deepEqual(await running.request('/products'), catalog);
    const third = await running.request('/products/1/ratings', { stars: 5 });
    assert.ok(third.rating.id > second.rating.id);
    assert.equal(third.rating_count, 3);
    assert.equal(third.rating_average, 3.3);
  } finally {
    await running?.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('creation normalizes optional plain text, ignores server-owned fields and persists exact public shape', async t => {
  const { connection, request } = await fixture(t);
  const before = Date.now();
  const response = await request('/products/1/ratings', {
    stars: 5, display_name: "  O'Brien  ", comment: '  <script>plain text</script>  ',
    id: 700, product_id: 3, created_at: '1900-01-01', seed_key: 'forged',
    rating_count: 99, rating_average: 1,
  });
  assert.deepEqual(Object.keys(response).sort(), ['rating', 'rating_average', 'rating_count']);
  const rating = response.rating;
  assert.deepEqual(Object.keys(rating).sort(),
    ['id', 'product_id', 'stars', 'display_name', 'comment', 'created_at'].sort());
  assert.equal(rating.id, 1);
  assert.equal(rating.product_id, 1);
  assert.equal(rating.display_name, "O'Brien");
  assert.equal(rating.comment, '<script>plain text</script>');
  assert.match(rating.created_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  assert.ok(Date.parse(rating.created_at) >= before && Date.parse(rating.created_at) <= Date.now());
  assert.equal(response.rating_average, 5);
  assert.equal(response.rating_count, 1);
  assert.equal(connection.prepare('SELECT seed_key FROM product_ratings').get().seed_key, null);
  assert.deepEqual(await request('/products/1/ratings'), {
    ratings: [rating], rating_average: 5, rating_count: 1,
  });
  for (const body of [
    { stars: 1 },
    { stars: 5, display_name: ' \t\n ', comment: '\r\n ' },
    { stars: 1, display_name: '', comment: '' },
  ]) {
    const created = await request('/products/2/ratings', body);
    assert.equal(created.rating.display_name, 'Anonymous');
    assert.equal(created.rating.comment, null);
  }
  const boundary = await request('/products/1/ratings', {
    stars: 1, display_name: `  ${'🚀'.repeat(20)}  `, comment: `\t${'🚀'.repeat(140)}\n`,
  });
  assert.equal(boundary.rating.display_name.length, 40);
  assert.equal(boundary.rating.comment.length, 280);
  assert.equal(boundary.rating_average, 3);
  assert.equal(boundary.rating_count, 2);
});

test('strict validation rejects wrong types, ranges and JS-code-unit lengths without writes', async t => {
  const { request, count } = await fixture(t);
  for (const [body, field, message] of [
    [{}, 'stars', /1.*5/],
    ...[0, 6, -1, 1.5, '5', null, true, [], {}].map(stars => [{ stars }, 'stars']),
    ...[null, 42, true, [], {}].map(display_name => [{ stars: 3, display_name }, 'display_name']),
    ...[null, 42, true, [], {}].map(comment => [{ stars: 3, comment }, 'comment']),
    [{ stars: 3, display_name: 'a'.repeat(41) }, 'display_name', /40/],
    [{ stars: 3, display_name: `${'🚀'.repeat(20)}a` }, 'display_name', /40/],
    [{ stars: 3, comment: 'x'.repeat(281) }, 'comment', /280/],
    [{ stars: 3, comment: `${'🚀'.repeat(140)}a` }, 'comment', /280/],
  ]) {
    const result = await request('/products/1/ratings', body, 400);
    assert.equal(result.error, 'Invalid rating');
    assert.deepEqual(result.details.formErrors, []);
    assert.ok(result.details.fieldErrors[field]?.length, JSON.stringify(body));
    if (message) assert.match(result.details.fieldErrors[field].join(' '), message);
    assert.equal(count(), 0);
  }
  for (const raw of ['', 'null', '[]', '"text"', '{', '{"stars":NaN}', '{"stars":Infinity}', '{"stars":1e999}']) {
    const result = await request('/products/1/ratings', raw, 400, true);
    assert.equal(result.error, 'Invalid rating');
    assert.ok(result.details.formErrors.length || result.details.fieldErrors.stars?.length);
    assert.equal(count(), 0);
  }
});

test('NUL characters anywhere in rating text return inline validation errors without writes', async t => {
  for (const [field, label] of [['display_name', 'Display name'], ['comment', 'Comment']]) {
    await t.test(field, async t => {
      const { request, count } = await fixture(t);
      for (const value of ['\u0000Ada', 'Ad\u0000a', 'Ada\u0000', '\u0000', ' \t\u0000Ada\n ']) {
        const result = await request('/products/1/ratings', { stars: 5, [field]: value }, 400);
        assert.deepEqual(result, {
          error: 'Invalid rating',
          details: {
            formErrors: [],
            fieldErrors: { [field]: [`${label} must not contain null characters`] },
          },
        });
        assert.equal(count(), 0);
      }
      const result = await request('/products/1/ratings', {
        stars: 5, display_name: '\u0000Ada', comment: 'Good\u0000',
      }, 400);
      assert.deepEqual(Object.keys(result.details.fieldErrors).sort(), ['comment', 'display_name']);
      assert.equal(count(), 0);
    });
  }
});

test('non-NUL text preserves content and inclusive trimmed JS-code-unit limits', async t => {
  const { request } = await fixture(t);
  const display_name = `Ada\u0001\té${'🚀'.repeat(16)}xx`;
  const comment = `<b>好\u0001\n${'🚀'.repeat(137)}`;
  assert.equal(display_name.length, 40);
  assert.equal(comment.length, 280);
  const response = await request('/products/1/ratings', {
    stars: 5, display_name: ` \t${display_name}\n `, comment: ` \r${comment}\t `,
  });
  assert.equal(response.rating.display_name, display_name);
  assert.equal(response.rating.comment, comment);
  assert.deepEqual(await request('/products/1/ratings'), {
    ratings: [response.rating], rating_average: 5, rating_count: 1,
  });
});

test('rating routes resolve safe IDs, existence and pizza category before body validation', async t => {
  const { request, count } = await fixture(t);
  for (const [id, status, error] of [
    ['0', 400, 'Invalid id'], ['-1', 400, 'Invalid id'], ['1.5', 400, 'Invalid id'],
    ['nope', 400, 'Invalid id'], ['Infinity', 400, 'Invalid id'],
    ['9007199254740992', 400, 'Invalid id'], ['%20', 400, 'Invalid id'],
    ['999', 404, 'Product not found'], ['9007199254740991', 404, 'Product not found'],
    ['3', 400, 'Only pizzas can be rated'],
  ]) {
    for (const body of [undefined, {}]) {
      assert.deepEqual(await request(`/products/${id}/ratings`, body, status), { error });
    }
  }
  assert.equal(count(), 0);
});

test('all-rating rounded summaries match list/detail/daily and preserve dietary AND/category filtering', async t => {
  const { request, connection } = await fixture(t);
  assert.deepEqual(await request('/products/1/ratings'), {
    ratings: [], rating_average: null, rating_count: 0,
  });
  for (const stars of [4, 4, 5]) await request('/products/1/ratings', { stars });
  // Even an out-of-band row on merchandise must not give it a public summary.
  connection.exec(`INSERT INTO product_ratings (product_id, stars, display_name, created_at)
    VALUES (3, 5, 'Internal test', '2026-01-01T00:00:00.000Z')`);
  const catalog = await request('/products');
  assert.deepEqual(catalog.map(p => [p.id, p.rating_average, p.rating_count]),
    [[1, 4.3, 3], [2, null, 0], [3, null, 0]]);
  for (const product of catalog) {
    assert.equal(product.price_cents, 1299);
    assert.equal(product.stock, 17);
    assert.deepEqual(await request(`/products/${product.id}`), product);
  }
  const daily = await request('/pizza-of-the-day');
  assert.deepEqual(daily.product, catalog.find(p => p.id === daily.product.id));
  assert.equal(daily.original_price_cents, daily.product.price_cents);
  assert.equal(daily.discounted_price_cents, 1039);
  assert.deepEqual(await request('/products?category=pizza&tags=vegetarian,spicy'), [catalog[0]]);
  assert.deepEqual(await request('/products?tags=spicy,vegan'), []);
  assert.deepEqual(await request('/products?category=merch&tags=vegetarian'), []);
  assert.deepEqual(await request('/products?category=merch'), [catalog[2]]);
});

test('latest 20 use descending timestamps then IDs, while average and count cover every rating', async t => {
  const { request, connection } = await fixture(t);
  const insert = connection.prepare(`INSERT INTO product_ratings
    (product_id, stars, display_name, created_at) VALUES (1, ?, 'Test', ?)`);
  const rows = [];
  for (let i = 0; i < 24; i++) {
    const created_at = i < 4 ? '2026-01-01T00:00:00.000Z' : '2026-02-01T00:00:00.000Z';
    const id = Number(insert.run(i < 4 ? 1 : 5, created_at).lastInsertRowid);
    rows.push({ id, created_at });
  }
  const result = await request('/products/1/ratings');
  assert.equal(result.ratings.length, 20);
  assert.deepEqual(result.ratings.map(r => [r.id, r.created_at]),
    rows.slice(4).reverse().map(r => [r.id, r.created_at]));
  assert.equal(result.rating_count, 24);
  assert.equal(result.rating_average, 4.3);
  assert.equal((await request('/products/1')).rating_average, 4.3);
});

test('storage failures hide internals and roll back both failed insert and failed post-insert summary', async t => {
  const { request, connection, count } = await fixture(t);
  connection.exec(`CREATE TRIGGER reject_rating AFTER INSERT ON product_ratings
    BEGIN SELECT RAISE(FAIL, 'private database details'); END`);
  assert.deepEqual(await request('/products/1/ratings', { stars: 4 }, 500),
    { error: 'Ratings request failed' });
  assert.equal(count(), 0);
  connection.exec('DROP TRIGGER reject_rating');
  const prepare = connection.prepare.bind(connection);
  connection.prepare = sql => {
    if (sql.includes('ROUND(AVG(stars)')) throw new Error('private summary failure');
    return prepare(sql);
  };
  try {
    assert.deepEqual(await request('/products/1/ratings', { stars: 4 }, 500),
      { error: 'Ratings request failed' });
    assert.equal(count(), 0);
    assert.deepEqual(await request('/products/1/ratings', undefined, 500),
      { error: 'Ratings request failed' });
  } finally {
    connection.prepare = prepare;
  }
  await request('/products/1/ratings', { stars: 4 });
  assert.equal(count(), 1);
  connection.exec('ALTER TABLE product_ratings RENAME TO inaccessible_ratings');
  assert.deepEqual(await request('/products/1/ratings', undefined, 500),
    { error: 'Ratings request failed' });
});

test('additive fresh/legacy/repeated startup preserves customer ratings, catalog and paid selections', () => {
  const fresh = new DatabaseSync(':memory:');
  const legacy = new DatabaseSync(':memory:');
  try {
    fresh.exec('PRAGMA foreign_keys = ON');
    migrate(fresh);
    seedIfEmpty(fresh);
    const sampleRows = fresh.prepare(`SELECT p.sku, r.* FROM product_ratings r
      JOIN products p ON p.id = r.product_id ORDER BY r.seed_key`).all();
    assert.equal(sampleRows.length, 3);
    assert.deepEqual([...new Set(sampleRows.map(r => r.sku))].sort(), ['PZ-ABDUCT', 'PZ-ROSWELL']);
    assert.ok(sampleRows.every(r => r.comment.startsWith('Sample rating:') && r.seed_key));
    assert.equal(fresh.prepare(`SELECT COUNT(*) AS n FROM products p WHERE category = 'pizza'
      AND NOT EXISTS (SELECT 1 FROM product_ratings r WHERE r.product_id = p.id)`).get().n, 6);
    assert.deepEqual(fresh.prepare(`SELECT ROUND(AVG(stars),1) AS average, COUNT(*) AS n
      FROM product_ratings WHERE product_id = (SELECT id FROM products WHERE sku = 'PZ-ROSWELL')`).get(),
    { __proto__: null, average: 4.5, n: 2 });
    const freshBefore = fresh.prepare('SELECT * FROM product_ratings ORDER BY id').all();
    migrate(fresh);
    seedIfEmpty(fresh);
    assert.deepEqual(fresh.prepare('SELECT * FROM product_ratings ORDER BY id').all(), freshBefore);

    // Construct the pre-ratings schema with shifted IDs, custom stock/pricing and paid snapshots.
    legacy.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE products (
        id INTEGER PRIMARY KEY AUTOINCREMENT, sku TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        description TEXT NOT NULL, price_cents INTEGER NOT NULL, category TEXT NOT NULL,
        image_url TEXT NOT NULL, stock INTEGER NOT NULL DEFAULT 100
      );
      CREATE TABLE orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, customer_name TEXT NOT NULL,
        customer_email TEXT NOT NULL, shipping_address TEXT NOT NULL,
        total_cents INTEGER NOT NULL, status TEXT NOT NULL
      );
      CREATE TABLE order_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id),
        product_id INTEGER NOT NULL REFERENCES products(id), quantity INTEGER NOT NULL,
        unit_price_cents INTEGER NOT NULL, name_snapshot TEXT NOT NULL
      );
      CREATE TABLE daily_pizza_selections (
        valid_date TEXT PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id)
      );
      INSERT INTO products VALUES
        (101, 'PZ-ROSWELL', 'Custom name', 'Keep', 2222, 'pizza', '/x', 7),
        (205, 'PZ-ABDUCT', 'Legacy pizza', 'Keep', 3333, 'pizza', '/y', 9),
        (900, 'CUSTOM', 'Unknown pizza', 'Keep', 4444, 'pizza', '/z', 11);
      INSERT INTO orders VALUES (41, '2026-01-01T00:00:00.000Z', 'Test', 't@example.com', 'Test', 2025, 'paid');
      INSERT INTO order_items VALUES (42, 41, 101, 3, 675, 'Paid name');
      INSERT INTO daily_pizza_selections VALUES ('2026-01-01', 205);
    `);
    const snapshot = () => ['products', 'orders', 'order_items', 'daily_pizza_selections']
      .map(table => legacy.prepare(`SELECT * FROM ${table} ORDER BY 1`).all());
    const before = snapshot();
    migrate(legacy);
    legacy.exec(`INSERT INTO product_ratings
      (product_id, stars, display_name, comment, created_at)
      VALUES (101, 2, 'Customer', 'Never overwrite', '2026-12-03T00:00:00.000Z')`);
    const customer = legacy.prepare('SELECT * FROM product_ratings WHERE seed_key IS NULL').get();
    for (let pass = 0; pass < 3; pass++) {
      migrate(legacy);
      seedIfEmpty(legacy);
      assert.deepEqual(snapshot(), before);
      assert.deepEqual(legacy.prepare('SELECT * FROM product_ratings WHERE seed_key IS NULL').get(), customer);
      assert.equal(legacy.prepare('SELECT COUNT(*) AS n FROM product_ratings').get().n, 4);
      assert.deepEqual(legacy.prepare(`SELECT DISTINCT product_id FROM product_ratings
        WHERE seed_key IS NOT NULL ORDER BY product_id`).all().map(r => r.product_id), [101, 205]);
    }
    assert.ok(legacy.prepare("PRAGMA index_info('product_ratings_recent')").all().length === 3);
    for (const [productId, stars, name, comment] of [
      [9999, 3, 'Test', null], [101, 0, 'Test', null], [101, 6, 'Test', null],
      [101, 1.5, 'Test', null], [101, 3, '', null], [101, 3, ' Test ', null],
      [101, 3, 'n'.repeat(41), null], [101, 3, 'Test', 'c'.repeat(281)],
    ]) {
      assert.throws(() => legacy.prepare(`INSERT INTO product_ratings
        (product_id, stars, display_name, comment, created_at) VALUES (?, ?, ?, ?, '2026-01-01T00:00:00.000Z')`)
        .run(productId, stars, name, comment), /CHECK|FOREIGN KEY/);
    }
  } finally {
    fresh.close();
    legacy.close();
  }
});

test('seed skips absent or nonpizza SKUs and its existing transaction rolls back every fixture', () => {
  const connection = new DatabaseSync(':memory:');
  try {
    migrate(connection);
    connection.exec(`INSERT INTO products
      (sku, name, description, price_cents, category, image_url)
      VALUES ('PZ-ROSWELL', 'Not a pizza', 'Test', 1, 'merch', '/test')`);
    seedIfEmpty(connection);
    assert.equal(connection.prepare('SELECT COUNT(*) AS n FROM product_ratings').get().n, 0);
    connection.exec(`UPDATE products SET category = 'pizza';
      CREATE TRIGGER reject_sample BEFORE INSERT ON product_ratings
      WHEN NEW.seed_key = 'pizza-ratings-v1:roswell-2'
      BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`);
    assert.throws(() => seedIfEmpty(connection), /fixture failure/);
    assert.equal(connection.prepare('SELECT COUNT(*) AS n FROM product_ratings').get().n, 0);
    assert.equal(connection.prepare('SELECT COUNT(*) AS n FROM product_dietary_tags').get().n, 0);
    connection.exec('DROP TRIGGER reject_sample');
    seedIfEmpty(connection);
    seedIfEmpty(connection);
    assert.equal(connection.prepare('SELECT COUNT(*) AS n FROM product_ratings').get().n, 2);
  } finally {
    connection.close();
  }
});
