const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const cache = new Map();
function load(filename) {
  if (!path.extname(filename)) filename += '.ts';
  if (cache.has(filename)) return cache.get(filename);
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    transformers: { before: [(context) => {
      const visit = (node) => {
        if (ts.isPropertyAccessExpression(node) && node.name.text === 'env' &&
            ts.isMetaProperty(node.expression)) return ts.factory.createObjectLiteralExpression();
        return ts.visitEachChild(node, visit, context);
      };
      return (node) => ts.visitNode(node, visit);
    }] },
  }).outputText;
  const exports = {};
  cache.set(filename, exports);
  new Function('exports', 'require', output)(exports, name =>
    name.startsWith('.') ? load(path.resolve(path.dirname(filename), name)) : require(name));
  return exports;
}

const { readDietaryFilters, writeDietaryFilters } = load(path.resolve(__dirname, '..', 'src', 'api', 'dietary.ts'));
const { api } = load(path.resolve(__dirname, '..', 'src', 'api', 'client.ts'));

test('URL filters accept empty selections and deduplicate exact tags in canonical order', () => {
  for (const search of ['', 'campaign=earth', 'tags=']) {
    assert.deepEqual(readDietaryFilters(new URLSearchParams(search)), { valid: true, tags: [] });
  }
  assert.deepEqual(readDietaryFilters(new URLSearchParams('tags=spicy,vegetarian,spicy,vegan')), {
    valid: true, tags: ['vegetarian', 'vegan', 'spicy'],
  });
  assert.deepEqual(readDietaryFilters(new URLSearchParams('tags=vegetarian%2Cspicy')), {
    valid: true, tags: ['vegetarian', 'spicy'],
  });
});

test('invalid URL filters reject the entire selection rather than silently broaden it', () => {
  for (const search of [
    'tags=unknown', 'tags=Vegan', 'tags=%20vegan', 'tags=vegan%20',
    'tags=vegetarian,', 'tags=,', 'tags=vegetarian,,spicy',
    'tags=vegan&tags=vegan', 'tags=&tags=', 'tags[]=vegan',
    'tags[0]=vegan', 'tags[unknown]=spicy', 'tags[__proto__]=vegan', 'tags=vegan&tags[]=spicy',
  ]) {
    assert.deepEqual(readDietaryFilters(new URLSearchParams(search)), { valid: false, tags: [] }, search);
  }
});

test('toggle/clear serialization preserves unrelated parameters and removes all dietary query shapes', () => {
  const original = new URLSearchParams('campaign=earth&tags=unknown&tags=vegan&tags[]=spicy&tags[0]=vegan&campaign=mars');
  const selected = writeDietaryFilters(original, ['spicy', 'vegetarian', 'spicy']);
  assert.deepEqual([...selected], [
    ['campaign', 'earth'], ['campaign', 'mars'], ['tags', 'vegetarian,spicy'],
  ]);
  assert.deepEqual([...writeDietaryFilters(original, [])], [['campaign', 'earth'], ['campaign', 'mars']]);
  assert.equal(original.getAll('tags').length, 2, 'does not mutate router search parameters');
});

test('listProducts keeps old callers unfiltered and passes canonical menu filters and cancellation', async (t) => {
  const priorFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = priorFetch; });
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, json: async () => [] };
  };
  await api.listProducts();
  await api.listProducts('pizza');
  await api.listProducts('merch');
  const controller = new AbortController();
  await api.listProducts('pizza', ['spicy', 'vegetarian', 'spicy'], controller.signal);
  assert.deepEqual(calls.slice(0, 3).map(call => call.url),
    ['/api/products', '/api/products?category=pizza', '/api/products?category=merch']);
  const menu = new URL(calls[3].url, 'http://localhost');
  assert.equal(menu.searchParams.get('category'), 'pizza');
  assert.deepEqual(menu.searchParams.getAll('tags'), ['vegetarian,spicy']);
  assert.equal(calls[3].init.signal, controller.signal);
  controller.abort();
  assert.equal(calls[3].init.signal.aborted, true);
});
