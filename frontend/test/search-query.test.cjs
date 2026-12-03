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

const { readProductSearch, writeProductSearch, isValidSearchTerm } = load(path.resolve(__dirname, '..', 'src', 'api', 'search.ts'));
const { readDietaryFilters, writeDietaryFilters } = load(path.resolve(__dirname, '..', 'src', 'api', 'dietary.ts'));
const { api } = load(path.resolve(__dirname, '..', 'src', 'api', 'client.ts'));

test('only absent q is unfiltered; scalar search trims without rewriting or changing case', () => {
  assert.deepEqual(readProductSearch(new URLSearchParams('campaign=earth')), { valid: true, draft: '', q: undefined });
  for (const q of ['ab', 'x'.repeat(50), '\u2003 Nebula Pizza \u00a0', '😀', '😀'.repeat(25), '%_\\\'"']) {
    const search = new URLSearchParams([['q', q], ['campaign', 'earth']]);
    const original = search.toString();
    assert.deepEqual(readProductSearch(search), { valid: true, draft: q, q: q.trim() });
    assert.equal(search.toString(), original, 'reading never canonicalizes history');
    assert.equal(isValidSearchTerm(q), true);
  }
});

test('invalid shared search shapes block the entire query and preserve meaningful editable scalar text', () => {
  for (const q of ['', ' \t\u2003', 'x', 'x'.repeat(51), '😀'.repeat(25) + 'x']) {
    assert.deepEqual(readProductSearch(new URLSearchParams([['q', q]])), { valid: false, draft: q });
    assert.equal(isValidSearchTerm(q), false, JSON.stringify(q));
  }
  for (const query of [
    'q=ab&q=ab', 'q=&q=', 'q=ab&q=cd', 'q[]=ab', 'q[0]=ab', 'q[name]=ab',
    'q[__proto__]=ab', 'q[=ab', 'q=editable&q[]=ab', 'q[]=ab&q=editable',
  ]) {
    const search = new URLSearchParams(query);
    assert.deepEqual(readProductSearch(search), { valid: false, draft: search.get('q') ?? '' }, query);
  }
  assert.deepEqual(readProductSearch(new URLSearchParams('query=ab&Q=cd&q-extra=ef')), {
    valid: true, draft: '', q: undefined,
  });
});

test('search serialization replaces every q shape but preserves tags and unrelated duplicate keys', () => {
  const search = new URLSearchParams('campaign=earth&q=old&q=bad&q[]=ab&q[0]=cd&q[=ef&tags=spicy,vegetarian&campaign=mars&Q=untouched');
  const original = search.toString();
  const next = writeProductSearch(search, ' \u2003 Nebula & %_\\ Pizza \u00a0');
  assert.deepEqual([...next], [
    ['campaign', 'earth'], ['tags', 'spicy,vegetarian'], ['campaign', 'mars'],
    ['Q', 'untouched'], ['q', 'Nebula & %_\\ Pizza'],
  ]);
  assert.deepEqual(readProductSearch(next), { valid: true, draft: 'Nebula & %_\\ Pizza', q: 'Nebula & %_\\ Pizza' });
  assert.deepEqual([...writeProductSearch(search)], [
    ['campaign', 'earth'], ['tags', 'spicy,vegetarian'], ['campaign', 'mars'], ['Q', 'untouched'],
  ]);
  assert.equal(search.toString(), original);
  for (const q of ['', ' ', 'x', 'x'.repeat(51)]) {
    assert.throws(() => writeProductSearch(search, q), /2.50/);
  }
});

test('search and dietary recovery never erase the independently invalid query', () => {
  const malformed = new URLSearchParams('campaign=earth&tags=unknown&tags[]=vegan&q=bad&q=duplicate&campaign=mars');
  const searchFixed = writeProductSearch(malformed, 'Valid term');
  assert.equal(readDietaryFilters(searchFixed).valid, false);
  assert.deepEqual(searchFixed.getAll('tags'), ['unknown']);
  const tagsFixed = writeDietaryFilters(malformed, ['spicy', 'vegetarian']);
  assert.equal(readProductSearch(tagsFixed).valid, false);
  assert.deepEqual(tagsFixed.getAll('q'), ['bad', 'duplicate']);
  assert.deepEqual([...writeDietaryFilters(searchFixed, [])], [
    ['campaign', 'earth'], ['campaign', 'mars'], ['q', 'Valid term'],
  ]);
  assert.deepEqual([...writeProductSearch(tagsFixed)], [
    ['campaign', 'earth'], ['campaign', 'mars'], ['tags', 'vegetarian,spicy'],
  ]);
});

test('listProducts fourth q is trimmed, encoded once and composes with canonical tags and third-argument signal', async t => {
  const priorFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = priorFetch; });
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, json: async () => [] };
  };
  const controller = new AbortController();
  const q = '  Nebula & %_\\ "Pizza"  ';
  await api.listProducts('pizza', ['spicy', 'vegetarian', 'spicy'], controller.signal, q);
  const query = new URL(calls[0].url, 'http://localhost').searchParams;
  assert.deepEqual([...query], [
    ['category', 'pizza'], ['tags', 'vegetarian,spicy'], ['q', q.trim()],
  ]);
  assert.equal(calls[0].init.signal, controller.signal);
  controller.abort();
  assert.equal(calls[0].init.signal.aborted, true);
  await api.listProducts('merch', [], undefined, 'Patch');
  assert.deepEqual([...new URL(calls[1].url, 'http://localhost').searchParams], [
    ['category', 'merch'], ['q', 'Patch'],
  ]);
  await api.listProducts();
  await api.listProducts('pizza');
  const oldSignal = new AbortController().signal;
  await api.listProducts('pizza', ['vegan'], oldSignal);
  assert.deepEqual(calls.slice(2).map(call => call.url), [
    '/api/products', '/api/products?category=pizza', '/api/products?category=pizza&tags=vegan',
  ]);
  assert.equal(calls[4].init.signal, oldSignal);
  for (const invalid of ['', ' ', 'x', 'x'.repeat(51)]) {
    await assert.rejects(async () => api.listProducts('pizza', [], undefined, invalid), /2.50/);
  }
  assert.equal(calls.length, 5, 'invalid q must never become q= or an unfiltered network request');
});
