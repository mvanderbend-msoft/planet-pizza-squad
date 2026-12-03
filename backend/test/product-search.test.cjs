const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const express = require('express');

process.env.DB_PATH = ':memory:';
const { db, migrate } = require('../dist/db');
const { createProductsRouter } = require('../dist/routes/products');
after(() => db.close());

const invalidSearch = {
  error: 'Invalid q: use one search string of 2-50 characters after trimming',
};

async function fixture(t, products, parser = 'extended') {
  const connection = new DatabaseSync(':memory:');
  connection.exec('PRAGMA foreign_keys = ON');
  migrate(connection);
  t.after(() => connection.close());
  const insert = connection.prepare(`INSERT INTO products
    (id, sku, name, description, price_cents, category, image_url, stock)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const expected = [];
  for (const { id, name, description = 'Plain recipe', category = 'pizza', tags = [] } of products) {
    const product = {
      id, sku: `SEARCH-${id}`, name, description, price_cents: 1200 + id,
      category, image_url: `/search-${id}.svg`, stock: id,
    };
    insert.run(...Object.values(product));
    for (const tag of tags) {
      connection.prepare('INSERT INTO product_dietary_tags VALUES (?, ?)').run(id, tag);
    }
    expected.push({
      ...product,
      dietary_tags: category === 'pizza'
        ? ['vegetarian', 'vegan', 'spicy'].filter(tag => tags.includes(tag)) : [],
      rating_average: null, rating_count: 0,
    });
  }
  expected.sort((a, b) => a.id - b.id);
  const app = express();
  app.set('query parser', parser);
  app.use('/api/products', createProductsRouter(connection));
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise((resolve, reject) =>
    server.close(error => error ? reject(error) : resolve())));
  async function get(query = '', status = 200) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/products${query}`);
    assert.equal(response.status, status, query);
    assert.match(response.headers.get('content-type'), /application\/json/);
    return response.json();
  }
  return { connection, get, expected };
}

function search(q, rest = '') {
  return `?q=${encodeURIComponent(q)}${rest}`;
}

test('literal name OR description search composes with category AND every tag and preserves products', async t => {
  const { connection, get, expected } = await fixture(t, [
    { id: 30, name: 'Nebula cap', category: 'merch' },
    { id: 20, name: 'NeBuLa special', tags: ['spicy', 'vegan', 'vegetarian'] },
    { id: 5, name: 'Plain pizza', description: 'A neBULa recipe', tags: ['spicy', 'vegetarian'] },
    { id: 10, name: 'Nebula single-tag', tags: ['vegetarian'] },
    { id: 40, name: 'Other pizza', tags: ['vegetarian', 'vegan', 'spicy'] },
    { id: 50, name: 'Plain shirt', description: 'A nebula print', category: 'merch',
      tags: ['vegetarian', 'vegan', 'spicy'] },
  ]);
  connection.exec(`
    INSERT INTO product_ratings (product_id, stars, display_name, created_at)
    VALUES (20, 4, 'Test', '2026-12-03T00:00:00.000Z'),
      (20, 4, 'Test', '2026-12-03T00:00:00.000Z'),
      (20, 5, 'Test', '2026-12-03T00:00:00.000Z'),
      (50, 5, 'Internal test', '2026-12-03T00:00:00.000Z');
    INSERT INTO orders (id, customer_name, customer_email, shipping_address, total_cents)
    VALUES (1, 'Test', 'test@example.com', 'Test', 2400);
    INSERT INTO order_items (order_id, product_id, quantity, unit_price_cents, name_snapshot)
    VALUES (1, 20, 2, 1200, 'Paid name');
    INSERT INTO daily_pizza_selections VALUES ('2026-12-03', 20);
  `);
  Object.assign(expected.find(p => p.id === 20), { rating_average: 4.3, rating_count: 3 });
  const snapshot = () => [
    'products', 'product_dietary_tags', 'product_ratings', 'orders',
    'order_items', 'daily_pizza_selections', 'order_tracking_steps',
  ].map(table => connection.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all());
  const before = snapshot();
  const matching = ids => expected.filter(p => ids.includes(p.id));
  assert.deepEqual(await get(), expected);
  assert.deepEqual(await get('?unrelated=kept'), expected);
  assert.deepEqual(await get('?tags='), expected);
  assert.deepEqual(await get('?category=pizza'), matching([5, 10, 20, 40]));
  assert.deepEqual(await get('?category=merch'), matching([30, 50]));
  assert.deepEqual(await get('?tags=vegetarian,spicy'), matching([5, 20, 40]));
  assert.deepEqual(await get(search('\u00a0\ufeff nEbUlA \r\n\t')), matching([5, 10, 20, 30, 50]));
  assert.deepEqual(await get(search('nebula', '&category=pizza')), matching([5, 10, 20]));
  assert.deepEqual(await get(search('nebula', '&category=merch')), matching([30, 50]));
  for (const rest of [
    '&tags=vegetarian,spicy', '&category=pizza&tags=spicy,vegetarian,spicy',
  ]) {
    assert.deepEqual(await get(search('nebula', rest)), matching([5, 20]));
  }
  assert.deepEqual(await get(search('nebula', '&tags=vegetarian,vegan,spicy')), matching([20]));
  assert.deepEqual(await get(search('nebula', '&category=merch&tags=spicy')), []);
  assert.deepEqual(await get(search('nebula', '&category=merch&tags=')), matching([30, 50]));
  assert.deepEqual(await get(search('no such product')), []);
  assert.deepEqual(await get(search('nebula recipe')), matching([5]));
  assert.deepEqual(await get(search('recipe nebula')), []);
  assert.deepEqual(await get(search('nebula plain')), []);
  assert.deepEqual(snapshot(), before);
});

test('search trims JavaScript whitespace and enforces inclusive JS-code-unit bounds', async t => {
  const { get, expected } = await fixture(t, [
    { id: 1, name: 'A QX recipe' },
    { id: 2, name: `A ${'Z'.repeat(50)} recipe` },
    { id: 3, name: '🚀'.repeat(25) },
  ]);
  for (const [q, ids] of [
    [' QX ', [1]], ['Z'.repeat(50), [2]], [`\t${'Z'.repeat(50)}\n`, [2]],
    ['🚀', [3]], ['🚀'.repeat(25), [3]],
  ]) {
    assert.deepEqual(await get(search(q)), expected.filter(p => ids.includes(p.id)), q);
  }
  for (const q of ['', ' ', '\t\r\n\u00a0\ufeff', 'x', ' \tx\n ', 'z'.repeat(51),
    ` ${'z'.repeat(51)} `, `${'🚀'.repeat(25)}x`]) {
    assert.deepEqual(await get(search(q), 400), invalidSearch, JSON.stringify(q));
  }
});

test('repeated and raw structured q keys are invalid with either Express query parser', async t => {
  for (const parser of ['simple', 'extended']) {
    await t.test(parser, async t => {
      const { get, expected } = await fixture(t, [
        { id: 1, name: 'Nebula' }, { id: 2, name: 'Other pizza' },
      ], parser);
      for (const query of [
        'q', 'q=nebula&q=nebula', 'q=&q=', 'q=nebula&q=other',
        'q[]=nebula', 'q[0]=nebula', 'q[name]=nebula', 'q[name][nested]=nebula',
        'q=nebula&q[]=nebula', 'q[name]=nebula&q=nebula', 'q[__proto__]=nebula',
        'q[constructor][prototype]=nebula', 'q%5Bname%5D=nebula',
        'q=nebula&%71=nebula', 'q=nebula&q[__proto__]=ignored',
      ]) {
        assert.deepEqual(await get(`?${query}`, 400), invalidSearch, query);
      }
      const beyondParserLimit = `?${'unrelated=x&'.repeat(1000)}`;
      assert.deepEqual(await get(`${beyondParserLimit}q=nebula`), [expected[0]]);
      assert.deepEqual(await get(`${beyondParserLimit}q=`, 400), invalidSearch);
    });
  }
});

test('metacharacters, Unicode, NUL and SQL-looking text remain literal contiguous data', async t => {
  const terms = ['50%', 'a_b', 'a\\b', "O'Brien", "' OR 1=1--", 'ÉTOILE', 'a\u0000B'];
  const { get, expected } = await fixture(t, [
    ...terms.map((term, i) => ({ id: i + 1, name: `Before ${term} after` })),
    { id: 20, name: 'Before 500 after aXb ab OBrien OR 11' },
  ]);
  for (const [i, term] of terms.entries()) {
    assert.deepEqual(await get(search(term.toLowerCase())), [expected[i]], term);
  }
  for (const term of ['%_', '_%', '\\%', 'ETOILE', 'before after']) {
    assert.deepEqual(await get(search(term)), [], term);
  }
  assert.deepEqual(await get(), expected);
});

test('valid search retains existing invalid tags and category responses', async t => {
  const { get } = await fixture(t, [{ id: 1, name: 'Nebula' }]);
  for (const tags of [
    'tags=unknown', 'tags=Vegetarian', 'tags=%20vegetarian', 'tags=vegetarian%20',
    'tags=vegetarian,', 'tags=,', 'tags=vegetarian,,spicy',
    'tags=vegetarian&tags=spicy', 'tags=&tags=', 'tags[]=vegetarian',
    'tags[0]=vegetarian', 'tags[name]=vegan', 'tags=vegetarian&tags[x]=spicy',
    'tags[__proto__]=vegetarian', 'tags[constructor][prototype]=vegan',
  ]) {
    const existing = await get(`?${tags}`, 400);
    assert.deepEqual(existing, {
      error: 'Invalid tags: use one comma-separated string of allowed values: vegetarian, vegan, spicy',
    });
    assert.deepEqual(await get(`?q=nebula&${tags}`, 400), existing, tags);
  }
  for (const category of ['category=invalid', 'category=', 'category=pizza&category=merch']) {
    const existing = await get(`?${category}`, 400);
    assert.equal(existing.error, 'Invalid query');
    assert.ok(existing.details.fieldErrors.category.length);
    assert.deepEqual(await get(`?q=nebula&${category}`, 400), existing, category);
  }
});
