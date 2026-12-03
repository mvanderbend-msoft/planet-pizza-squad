const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

// React's browser event system must see the DOM before react-dom is loaded.
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
const originals = new Map();
for (const [name, value] of Object.entries({
  window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement, localStorage: dom.window.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
const React = require('react');
const { act } = React;
const { createRoot } = require('react-dom/client');
const { MemoryRouter, useNavigate, useLocation, useNavigationType } = require('react-router-dom');
after(() => {
  dom.window.close();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
});

function loadProduction() {
  const cache = new Map();
  function load(filename) {
    if (!path.extname(filename)) filename += fs.existsSync(`${filename}.tsx`) ? '.tsx' : '.ts';
    if (cache.has(filename)) return cache.get(filename);
    const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
      transformers: { before: [(context) => {
        const visit = (node) => {
          if (ts.isPropertyAccessExpression(node) && node.name.text === 'env' &&
              ts.isMetaProperty(node.expression)) return ts.factory.createObjectLiteralExpression();
          return ts.visitEachChild(node, visit, context);
        };
        return (node) => ts.visitNode(node, visit);
      }] },
    }).outputText;
    const module = { exports: {} };
    cache.set(filename, module.exports);
    new Function('exports', 'require', output)(module.exports, name =>
      name.startsWith('.') ? load(path.resolve(path.dirname(filename), name)) : require(name));
    return module.exports;
  }
  const src = path.join(__dirname, '..', 'src');
  return {
    App: load(path.join(src, 'App.tsx')).default,
    CartProvider: load(path.join(src, 'context', 'CartContext.tsx')).CartProvider,
    DailyPromotionProvider: load(path.join(src, 'context', 'DailyPromotionContext.tsx')).DailyPromotionProvider,
  };
}
const production = loadProduction();
const pizza = {
  id: 71, sku: 'SEARCH-71', name: 'Orbit basil pizza', description: 'Basil and dairy, with a spicy finish',
  category: 'pizza', price_cents: 1599, stock: 12, dietary_tags: ['vegetarian', 'spicy'],
  image_url: '/images/placeholder.svg', rating_average: 4.5, rating_count: 7,
};
const other = { ...pizza, id: 72, name: 'Comet mushroom pizza', dietary_tags: ['vegetarian'] };
const merch = { ...pizza, id: 73, name: 'Orbit embroidered patch', category: 'merch', dietary_tags: [] };
const stale = { ...pizza, id: 74, name: 'Obsolete result must never appear' };
const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300, status,
  json: async () => body, text: async () => JSON.stringify(body),
});

async function mount(t, entry = '/pizzas', { strict = false, cart = [] } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const priorFetch = globalThis.fetch;
  const requests = [];
  const promotions = [];
  // Deliberately ignore cancellation: settlement ownership must work without fetch's cooperation.
  globalThis.fetch = (url, init = {}) => {
    if (url === '/api/pizza-of-the-day') {
      promotions.push({ url, init });
      return Promise.resolve(response({
        product: pizza, original_price_cents: 1599, discounted_price_cents: 1279,
        valid_date: new Date().toISOString().slice(0, 10),
      }));
    }
    return new Promise((resolve, reject) => requests.push({
      url, init, resolve: (body, status) => resolve(response(body, status)), reject,
    }));
  };
  localStorage.clear();
  localStorage.setItem('planet-pizza-cart', JSON.stringify(cart));
  const host = document.createElement('div');
  document.body.append(host);
  let root, navigate, location, action, mounted = false;
  const history = [];
  function Probe() {
    navigate = useNavigate();
    location = useLocation();
    action = useNavigationType();
    React.useLayoutEffect(() => {
      history.push({ url: location.pathname + location.search, key: location.key, action });
    }, [location]);
    return null;
  }
  const flush = (fn = () => {}) => act(async () => {
    await fn();
    await new Promise(resolve => setImmediate(resolve));
  });
  async function render(url) {
    root = createRoot(host);
    mounted = true;
    const { App, CartProvider, DailyPromotionProvider } = production;
    const tree = React.createElement(MemoryRouter, { initialEntries: [url] },
      React.createElement(DailyPromotionProvider, null, React.createElement(CartProvider, null,
        React.createElement(Probe), React.createElement(App))));
    await flush(() => root.render(strict ? React.createElement(React.StrictMode, null, tree) : tree));
  }
  const unmount = () => flush(() => {
    if (mounted) root.unmount();
    mounted = false;
  });
  t.after(async () => {
    try {
      await unmount();
      await flush(() => requests.forEach(r => r.reject(new Error('Fixture disposed'))));
    } finally {
      t.mock.timers.reset();
      host.remove();
      localStorage.clear();
      globalThis.fetch = priorFetch;
    }
  });
  await render(entry);
  return {
    host, requests, promotions, history, flush, unmount,
    get location() { return location.pathname + location.search; },
    get search() { return new URLSearchParams(location.search); },
    get action() { return action; },
    get lists() { return requests.filter(r => new URL(r.url, 'http://localhost').pathname === '/api/products'); },
    get input() {
      const label = [...host.querySelectorAll('label')].find(n => n.textContent === 'Search products');
      assert.ok(label, 'visible search label');
      const input = document.getElementById(label.htmlFor);
      assert.ok(input && host.contains(input), 'label is associated with mounted input');
      assert.equal(input.type, 'search');
      assert.equal(input.disabled, false);
      assert.equal(input.tabIndex, 0, 'search is keyboard focusable');
      return input;
    },
    button: name => [...host.querySelectorAll('button')].find(n => n.textContent === name),
    click: node => flush(() => {
      assert.ok(node, 'named button exists');
      assert.equal(node.disabled, false);
      assert.equal(node.tagName, 'BUTTON');
      node.click();
    }),
    type: value => flush(() => {
      const label = [...host.querySelectorAll('label')].find(n => n.textContent === 'Search products');
      const input = document.getElementById(label.htmlFor);
      input.focus();
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    }),
    tick: ms => flush(() => t.mock.timers.tick(ms)),
    go: to => flush(() => navigate(to)),
    reload: async () => {
      const url = location.pathname + location.search;
      await unmount();
      await render(url);
    },
  };
}

function assertRequest(request, category, q, tags) {
  assert.ok(request, 'catalog request exists');
  const query = new URL(request.url, 'http://localhost').searchParams;
  assert.deepEqual([...query].sort(), [
    ...(category === undefined ? [] : [['category', category]]), ...(q === undefined ? [] : [['q', q]]),
    ...(tags === undefined ? [] : [['tags', tags]]),
  ].sort(), 'exact catalog transport, with absent rather than empty q');
}
function names(h) {
  return [...h.host.querySelectorAll('main .card img')].map(img => img.alt);
}
function alerts(h) {
  return [...h.host.querySelectorAll('main [role=alert]')].map(n => n.textContent).join('\n');
}
function status(h) {
  return [...h.host.querySelectorAll('main [role=status]')].map(n => n.textContent).join('\n');
}
async function settle(h, products, request = h.lists.at(-1)) {
  await h.flush(() => request.resolve(products));
  assert.deepEqual(names(h), products.map(p => p.name));
  assert.equal(alerts(h), '');
}
function assertGuidance(h) {
  assert.equal(h.input.getAttribute('aria-invalid'), 'true');
  const descriptions = h.input.getAttribute('aria-describedby').split(/\s+/).map(id => document.getElementById(id));
  assert.ok(descriptions.every(Boolean), 'all accessible descriptions exist');
  assert.ok(descriptions.some(n => n.getAttribute('role') === 'alert' && /2–50 characters/.test(n.textContent)),
    'invalid length has associated accessible guidance');
}
function assertNoQ(h) {
  assert.equal([...h.search.keys()].some(k => k === 'q' || k.startsWith('q[')), false);
}

test('300 ms debounce restarts on typing, commits one trimmed latest q with PUSH, not keystrokes', async t => {
  const h = await mount(t, '/pizzas?campaign=one&campaign=two');
  assertRequest(h.lists[0], 'pizza');
  assert.ok(h.lists[0].init.signal instanceof AbortSignal);
  await settle(h, [other]);
  const initialHistory = h.history.length;
  await h.type('Or');
  await h.tick(200);
  await h.type('Orbit');
  await h.tick(299);
  assert.equal(h.lists.length, 1);
  assert.equal(h.history.length, initialHistory);
  assert.deepEqual(names(h), [other.name]);
  await h.type('  OrBiT basil  ');
  await h.tick(299);
  assert.equal(h.lists.length, 1);
  assert.equal(h.history.length, initialHistory);
  await h.tick(1);
  assert.equal(h.lists.length, 2);
  assertRequest(h.lists[1], 'pizza', 'OrBiT basil');
  assert.equal(h.search.get('q'), 'OrBiT basil');
  assert.deepEqual(h.search.getAll('campaign'), ['one', 'two']);
  assert.equal(h.history.length, initialHistory + 1);
  assert.equal(h.action, 'PUSH');
  assert.match(status(h), /Scanning the cosmos/);
  await settle(h, [pizza]);
  await h.tick(600);
  assert.equal(h.lists.length, 2);
  await h.go(-1);
  assert.equal(h.action, 'POP');
  assert.equal(h.input.value, '');
  assertRequest(h.lists.at(-1), 'pizza');
});

for (const invalid of ['x', 'x'.repeat(51)]) {
  test(`invalid ${invalid.length}-character draft cancels older work without broadening committed results`, async t => {
    const h = await mount(t, '/pizzas?q=Orbit');
    await settle(h, [pizza]);
    await h.type('Comet');
    await h.tick(100);
    await h.type(invalid);
    assertGuidance(h);
    assert.equal(h.input.value, invalid, 'invalid draft remains editable');
    await h.tick(600);
    assert.equal(h.lists.length, 1);
    assert.equal(h.history.length, 1);
    assert.equal(h.search.get('q'), 'Orbit');
    assert.deepEqual(names(h), [pizza.name]);
    assert.doesNotMatch(status(h), /No products match/);
    await h.type('  Comet  ');
    assert.equal(h.input.getAttribute('aria-invalid'), 'false');
    await h.tick(299);
    assert.equal(h.lists.length, 1);
    await h.tick(1);
    assertRequest(h.lists.at(-1), 'pizza', 'Comet');
    await settle(h, [other]);
  });
}

for (const blank of ['', ' \t ']) {
  test(`typing ${JSON.stringify(blank)} clears immediately and cancels pending draft`, async t => {
    const h = await mount(t, '/pizzas?q=Orbit&tags=vegetarian&ref=a&ref=b');
    const old = h.lists[0];
    await h.type('Comet');
    await h.tick(200);
    await h.type(blank);
    assert.equal(h.input.value, '');
    assertNoQ(h);
    assert.equal(h.search.get('tags'), 'vegetarian');
    assert.deepEqual(h.search.getAll('ref'), ['a', 'b']);
    assertRequest(h.lists.at(-1), 'pizza', undefined, 'vegetarian');
    assert.equal(old.init.signal.aborted, true);
    await settle(h, [other]);
    await h.tick(600);
    assert.equal(h.lists.length, 2, 'cleared timer cannot restore old draft');
    assertNoQ(h);
  });
}

test('padded deep link and reload apply immediately without rewriting history; independent clear controls preserve the other filter', async t => {
  const entry = '/pizzas?q=%20OrBiT%20&tags=spicy,vegetarian&ref=a&ref=b';
  const h = await mount(t, entry);
  assert.equal(h.input.value, 'OrBiT');
  assert.equal(h.location, entry);
  assert.equal(h.history.length, 1);
  assert.equal(h.action, 'POP');
  assert.equal(h.button('Spicy').getAttribute('aria-pressed'), 'true');
  assert.equal(h.button('Vegetarian').getAttribute('aria-pressed'), 'true');
  assertRequest(h.lists[0], 'pizza', 'OrBiT', 'vegetarian,spicy');
  await settle(h, [pizza]);
  await h.reload();
  assert.equal(h.location, entry);
  assert.equal(h.action, 'POP');
  assert.equal(h.input.value, 'OrBiT');
  assertRequest(h.lists.at(-1), 'pizza', 'OrBiT', 'vegetarian,spicy');
  await h.click(h.button('Clear filters'));
  assert.equal(h.search.get('q'), ' OrBiT ', 'tag write does not canonicalize an unrelated valid deep link');
  assert.equal(h.search.has('tags'), false);
  assertRequest(h.lists.at(-1), 'pizza', 'OrBiT');
  await h.click(h.button('Spicy'));
  await h.type('pending');
  await h.click(h.button('Clear search'));
  assertNoQ(h);
  assert.equal(h.search.get('tags'), 'spicy');
  assert.deepEqual(h.search.getAll('ref'), ['a', 'b']);
  assertRequest(h.lists.at(-1), 'pizza', undefined, 'spicy');
  const count = h.lists.length;
  await h.tick(600);
  assert.equal(h.lists.length, count);
  assert.equal(h.input.value, '');
});

test('own immediate tag PUSH preserves pending draft and commits with latest tags and duplicate URL parameters', async t => {
  const h = await mount(t, '/pizzas?q=Orbit&tags=vegetarian&ref=a&ref=b');
  await settle(h, [pizza]);
  await h.type('  Comet  ');
  await h.tick(150);
  await h.click(h.button('Spicy'));
  assert.equal(h.input.value, '  Comet  ');
  assert.equal(h.action, 'PUSH');
  assertRequest(h.lists.at(-1), 'pizza', 'Orbit', 'vegetarian,spicy');
  await h.click(h.button('Vegetarian'));
  assertRequest(h.lists.at(-1), 'pizza', 'Orbit', 'spicy');
  assert.equal(h.input.value, '  Comet  ');
  await h.tick(149);
  assert.equal(h.search.get('q'), 'Orbit');
  await h.tick(1);
  assert.equal(h.lists.length, 4);
  assertRequest(h.lists.at(-1), 'pizza', 'Comet', 'spicy');
  assert.equal(h.search.get('tags'), 'spicy');
  assert.deepEqual(h.search.getAll('ref'), ['a', 'b']);
  await settle(h, [other]);
  await h.type('Basil');
  await h.tick(100);
  await h.click(h.button('Clear filters'));
  assert.equal(h.input.value, 'Basil');
  assertRequest(h.lists.at(-1), 'pizza', 'Comet');
  await h.tick(200);
  assertRequest(h.lists.at(-1), 'pizza', 'Basil');
  assert.equal(h.search.has('tags'), false, 'pending draft must not resurrect cleared tags');
});

test('merch search deep link, reload and typing stay in category and ignore dietary URL tags', async t => {
  const entry = '/merch?q=%20Patch%20&tags=invalid&ref=a&ref=b';
  const h = await mount(t, entry);
  assert.equal(h.input.value, 'Patch');
  assertRequest(h.lists[0], 'merch', 'Patch');
  assert.equal(h.host.querySelector('fieldset'), null);
  await settle(h, [merch]);
  await h.reload();
  assert.equal(h.location, entry);
  assert.equal(h.action, 'POP');
  assert.equal(h.input.value, 'Patch');
  assertRequest(h.lists.at(-1), 'merch', 'Patch');
  await h.type('  Orbit  ');
  await h.tick(299);
  assert.equal(h.search.get('q'), ' Patch ');
  await h.tick(1);
  assertRequest(h.lists.at(-1), 'merch', 'Orbit');
  assert.equal(h.action, 'PUSH');
  assert.equal(h.search.get('tags'), 'invalid', 'search does not erase unrelated ignored merch tags');
  assert.deepEqual(h.search.getAll('ref'), ['a', 'b']);
  await settle(h, [merch]);
  await h.go(-1);
  assert.equal(h.input.value, 'Patch');
  assertRequest(h.lists.at(-1), 'merch', 'Patch');
});

test('Back/Forward immediately restore committed input and requests, canceling pending edits', async t => {
  const h = await mount(t, '/pizzas?q=Orbit&tags=spicy');
  await h.type('Comet');
  await h.tick(300);
  assertRequest(h.lists.at(-1), 'pizza', 'Comet', 'spicy');
  await h.type('ghost');
  await h.tick(100);
  await h.go(-1);
  assert.equal(h.action, 'POP');
  assert.equal(h.input.value, 'Orbit');
  assertRequest(h.lists.at(-1), 'pizza', 'Orbit', 'spicy');
  await settle(h, [pizza]);
  await h.tick(600);
  assert.equal(h.search.get('q'), 'Orbit');
  assert.equal(h.lists.length, 3);
  await h.go(1);
  assert.equal(h.input.value, 'Comet');
  assertRequest(h.lists.at(-1), 'pizza', 'Comet', 'spicy');
  await settle(h, [other]);
});

for (const destination of [
  '/pizzas?q=External&tags=vegan&ref=new&ref=latest',
  '/pizzas?q=Orbit&tags=spicy&external=1',
  '/merch?q=Patch&tags=not-a-diet',
  '/orders/track',
]) {
  test(`external navigation to ${destination} cancels pending search without a ghost commit`, async t => {
    const h = await mount(t, '/pizzas?q=Orbit&tags=spicy');
    await h.type('ghost');
    await h.tick(100);
    await h.go(destination);
    if (destination.startsWith('/pizzas')) {
      assert.equal(h.input.value, new URL(destination, 'http://localhost').searchParams.get('q'));
      assertRequest(h.lists.at(-1), 'pizza', h.search.get('q'), h.search.get('tags'));
      assert.equal(h.button('Vegan').getAttribute('aria-pressed'), String(h.search.get('tags') === 'vegan'));
    } else if (destination.startsWith('/merch')) {
      assert.equal(h.input.value, 'Patch');
      assertRequest(h.lists.at(-1), 'merch', 'Patch');
      assert.equal(h.host.querySelector('fieldset'), null);
      await settle(h, [merch]);
    } else {
      assert.equal(h.host.querySelector('input[type=search]'), null);
    }
    const count = h.lists.length;
    await h.tick(600);
    assert.equal(h.location, destination);
    assert.equal(h.lists.length, count);
  });
}

for (const [query, draft] of [
  ['q=', ''], ['q=%20%20', '  '], ['q=x', 'x'], [`q=${'x'.repeat(51)}`, 'x'.repeat(51)],
  ['q=Orbit&q=Orbit', 'Orbit'], ['q=Orbit&q=', 'Orbit'],
  ['q%5B%5D=Orbit', ''], ['q%5B0%5D=Orbit', ''], ['q%5Bname%5D=Orbit', ''],
  ['q=Orbit&q%5Bname%5D=Comet', 'Orbit'],
]) {
  test(`invalid shared ${query} blocks catalog and Clear search removes every q shape only`, async t => {
    const h = await mount(t, `/pizzas?${query}&tags=spicy&ref=a&ref=b`);
    assert.equal(h.input.value, draft);
    assert.equal(h.input.getAttribute('aria-invalid'), 'true');
    assert.match(alerts(h), /Invalid search URL/);
    const described = h.input.getAttribute('aria-describedby').split(/\s+/).map(id => document.getElementById(id));
    assert.ok(described.some(n => n?.getAttribute('role') === 'alert' && /Invalid search URL/.test(n.textContent)));
    assert.equal(h.lists.length, 0);
    assert.ok(h.promotions.length > 0, 'independent promotion request is allowed');
    assert.deepEqual(names(h), []);
    assert.equal(status(h), '', 'invalid URL is not loading or no matches');
    await h.tick(600);
    assert.equal(h.lists.length, 0, 'invalid shared URL never silently broadens');
    await h.click(h.button('Clear search'));
    assert.equal(h.input.value, '');
    assertNoQ(h);
    assert.equal(h.search.get('tags'), 'spicy');
    assert.deepEqual(h.search.getAll('ref'), ['a', 'b']);
    assertRequest(h.lists[0], 'pizza', undefined, 'spicy');
    await settle(h, [pizza]);
  });
}

test('editing structured/duplicate shared q recovers only after 300 ms and writes a single scalar', async t => {
  const h = await mount(t, '/pizzas?q=old&q=other&q%5B%5D=hidden&tags=vegetarian&ref=a&ref=b');
  await h.type('  Basil  ');
  await h.tick(299);
  assert.equal(h.lists.length, 0);
  assert.match(alerts(h), /Invalid search URL/);
  await h.tick(1);
  assert.equal(h.input.getAttribute('aria-invalid'), 'false');
  assert.deepEqual([...h.search].filter(([key]) => key === 'q' || key.startsWith('q[')), [['q', 'Basil']]);
  assert.equal(h.action, 'PUSH');
  assert.deepEqual(h.search.getAll('ref'), ['a', 'b']);
  assertRequest(h.lists[0], 'pizza', 'Basil', 'vegetarian');
  await settle(h, [pizza]);
});

for (const first of ['search', 'tags']) {
  test(`combined invalid q and tags require independent recovery (${first} first)`, async t => {
    const h = await mount(t, '/pizzas?q=x&q%5B%5D=Orbit&tags=invalid&ref=a&ref=b');
    assert.match(alerts(h), /Invalid search URL/);
    assert.match(alerts(h), /Invalid dietary filters/);
    assert.equal(h.lists.length, 0);
    if (first === 'search') {
      await h.type('Basil');
      await h.tick(300);
      assert.equal(h.search.get('q'), 'Basil');
      assert.equal(h.search.get('tags'), 'invalid');
      assert.doesNotMatch(alerts(h), /Invalid search URL/);
      assert.match(alerts(h), /Invalid dietary filters/);
      assert.equal(h.lists.length, 0);
      await h.click(h.button('Clear filters'));
      assertRequest(h.lists[0], 'pizza', 'Basil');
    } else {
      await h.click(h.button('Clear filters'));
      assert.equal(h.search.has('tags'), false);
      assert.equal(h.search.get('q'), 'x');
      assert.equal(h.search.has('q[]'), true);
      assert.match(alerts(h), /Invalid search URL/);
      assert.doesNotMatch(alerts(h), /Invalid dietary filters/);
      assert.equal(h.lists.length, 0);
      await h.click(h.button('Clear search'));
      assertRequest(h.lists[0], 'pizza');
    }
    assert.deepEqual(h.search.getAll('ref'), ['a', 'b']);
    await settle(h, [pizza]);
  });
}

test('successful empty search is exact escaped committed text, distinct from loading, invalid drafts and errors', async t => {
  const term = `O'<b>orbit</b>`;
  const h = await mount(t, `/pizzas?q=${encodeURIComponent(` ${term} `)}&tags=spicy`);
  assertRequest(h.lists[0], 'pizza', term, 'spicy');
  assert.match(status(h), /Scanning the cosmos/);
  assert.doesNotMatch(status(h), /No products match/);
  await settle(h, []);
  const message = h.host.querySelector('main [role=status] p');
  assert.equal(message.textContent, `No products match '${term}'`);
  assert.equal(message.children.length, 0, 'markup is literal React text, not injected elements');
  await h.type('Pending');
  assert.equal(message.textContent, `No products match '${term}'`, 'message uses committed, not draft term');
  await h.type('x');
  assertGuidance(h);
  assert.doesNotMatch(status(h), /No products match/);
  await h.type('Failure');
  await h.tick(300);
  assert.match(status(h), /Scanning the cosmos/);
  await h.flush(() => h.lists.at(-1).resolve({ error: 'Search service unavailable' }, 503));
  assert.match(alerts(h), /Failed to load:.*Search service unavailable/);
  assert.doesNotMatch(status(h), /No products match|Scanning the cosmos/);
  await h.type(term);
  await h.tick(300);
  await settle(h, []);
  assert.equal(h.host.querySelector('main [role=status] p').textContent, `No products match '${term}'`);
  const emptyClear = [...h.host.querySelectorAll('main [role=status] button')].find(n => n.textContent === 'Clear search');
  await h.click(emptyClear);
  assertNoQ(h);
  assert.equal(h.search.get('tags'), 'spicy');
  assertRequest(h.lists.at(-1), 'pizza', undefined, 'spicy');
  await settle(h, [pizza]);
});

for (const [route, category, message] of [
  ['/pizzas', 'pizza', 'No pizzas match these filters. Try clearing them to explore the menu.'],
  ['/merch', 'merch', 'No merchandise is available right now.'],
]) {
  test(`clearing search on ${route} restores the existing unsearched empty state`, async t => {
    const h = await mount(t, `${route}?q=missing`);
    await settle(h, []);
    await h.click(h.button('Clear search'));
    assertRequest(h.lists.at(-1), category);
    await settle(h, []);
    assert.equal(h.host.querySelector('main [role=status] p').textContent, message);
    assert.doesNotMatch(status(h), /No products match/);
  });
}

const settlements = {
  success: request => request.resolve([stale]),
  transport: request => request.reject(new Error('Obsolete transport failure')),
  HTTP: request => request.resolve({ error: 'Obsolete HTTP failure' }, 500),
};
const transitions = {
  'overlapping debounced queries': async h => {
    await h.type('Comet');
    await h.tick(300);
    return ['pizza', 'Comet', 'spicy', other];
  },
  'clear during in-flight search and pending typing': async h => {
    await h.type('ghost');
    await h.tick(100);
    await h.click(h.button('Clear search'));
    return ['pizza', undefined, 'spicy', other];
  },
  'Back then Forward': async h => {
    await h.go('/pizzas?q=Comet&tags=spicy');
    await h.go(-1);
    await h.go(1);
    return ['pizza', 'Comet', 'spicy', other];
  },
  'same-key A-B-A': async h => {
    await h.go('/pizzas?q=Comet&tags=spicy');
    await h.go('/pizzas?q=Orbit&tags=spicy');
    return ['pizza', 'Orbit', 'spicy', pizza];
  },
  'pizza to merch': async h => {
    await h.type('ghost');
    await h.go('/merch?q=Patch&tags=spicy');
    return ['merch', 'Patch', undefined, merch];
  },
};

for (const [transition, navigate] of Object.entries(transitions)) {
  for (const [kind, finish] of Object.entries(settlements)) {
    test(`stale ${kind} cannot settle ${transition}, even when fetch ignores abort`, async t => {
      const h = await mount(t, '/pizzas?q=Orbit&tags=spicy');
      const obsolete = h.lists[0];
      const [category, q, tags, currentProduct] = await navigate(h);
      assert.equal(obsolete.init.signal.aborted, true);
      const current = h.lists.at(-1);
      assert.notEqual(current, obsolete);
      assertRequest(current, category, q, tags);
      assert.equal(current.init.signal.aborted, false);
      // Settle all prior generations while the newest is still loading, including equal-key A.
      for (const prior of h.lists.slice(0, -1)) {
        await h.flush(() => finish(prior));
        assert.deepEqual(names(h), [], 'each obsolete generation must leave the current request loading');
        assert.equal(alerts(h), '');
        assert.match(status(h), /Scanning the cosmos/);
      }
      await settle(h, [currentProduct], current);
      await h.tick(600);
      assert.deepEqual(names(h), [currentProduct.name]);
      assert.equal(alerts(h), '');
      assert.equal(h.search.get('q') ?? undefined, q, 'no canceled timer can navigate afterward');
      assert.equal(h.lists.at(-1), current);
    });
  }
}

for (const [kind, finish] of Object.entries(settlements)) {
  test(`invalid q navigation cancels pending work and rejects stale ${kind} before recovery`, async t => {
    const h = await mount(t, '/pizzas?q=Orbit&tags=spicy');
    const obsolete = h.lists[0];
    await h.type('ghost');
    await h.tick(100);
    await h.go('/pizzas?q%5B%5D=invalid&tags=spicy');
    assert.equal(obsolete.init.signal.aborted, true);
    assert.equal(h.lists.length, 1);
    assert.match(alerts(h), /Invalid search URL/);
    await h.flush(() => finish(obsolete));
    assert.deepEqual(names(h), []);
    assert.match(alerts(h), /Invalid search URL/);
    assert.doesNotMatch(alerts(h), /Obsolete/);
    await h.tick(600);
    assert.equal(h.lists.length, 1);
    assert.equal(h.input.value, '');
    await h.click(h.button('Clear search'));
    assertRequest(h.lists.at(-1), 'pizza', undefined, 'spicy');
    await settle(h, [other]);
  });
}

test('late stale success and errors cannot overwrite already-rendered current results', async t => {
  const h = await mount(t, '/pizzas?q=Orbit');
  const success = h.lists.at(-1);
  await h.go('/pizzas?q=Comet');
  const transport = h.lists.at(-1);
  await h.go('/pizzas?q=Basil');
  const http = h.lists.at(-1);
  await h.go('/pizzas?q=Orbit');
  await settle(h, [pizza]);
  await h.flush(() => settlements.success(success));
  assert.deepEqual(names(h), [pizza.name]);
  await h.flush(() => settlements.transport(transport));
  assert.deepEqual(names(h), [pizza.name]);
  assert.equal(alerts(h), '');
  await h.flush(() => settlements.HTTP(http));
  assert.deepEqual(names(h), [pizza.name]);
  assert.equal(alerts(h), '');
});

test('StrictMode aborts replayed requests; unmount cancels pending timer and ignores all late settlements', async t => {
  const h = await mount(t, '/pizzas?q=Orbit', { strict: true });
  assert.equal(h.lists.length, 2, 'StrictMode really replays production request effect');
  const [replay, active] = h.lists;
  assert.equal(replay.init.signal.aborted, true);
  assert.equal(active.init.signal.aborted, false);
  await h.flush(() => replay.resolve([stale]));
  assert.deepEqual(names(h), []);
  assert.match(status(h), /Scanning the cosmos/);
  await settle(h, [pizza], active);
  await h.go('/pizzas?q=Comet');
  const pending = h.lists.at(-1);
  assertRequest(pending, 'pizza', 'Comet');
  await h.type('ghost');
  await h.tick(299);
  const historyCount = h.history.length;
  await h.unmount();
  assert.equal(active.init.signal.aborted, true);
  assert.equal(pending.init.signal.aborted, true);
  await h.tick(1000);
  assert.equal(h.lists.length, 3);
  assert.equal(h.history.length, historyCount);
  assert.equal(h.host.childNodes.length, 0);
  await h.flush(() => pending.resolve([stale]));
  assert.equal(h.host.childNodes.length, 0);
});

for (const [kind, finish] of Object.entries(settlements)) {
  test(`unmount aborts in-flight search and ignores late ${kind} without a timer navigation`, async t => {
    const h = await mount(t, '/pizzas?q=Orbit');
    const request = h.lists[0];
    await h.type('ghost');
    await h.tick(299);
    await h.unmount();
    assert.equal(request.init.signal.aborted, true);
    await h.flush(() => finish(request));
    await h.tick(1000);
    assert.equal(h.host.childNodes.length, 0);
    assert.equal(h.lists.length, 1);
    assert.equal(h.history.length, 1);
  });
}

test('searched real card preserves ratings, base price, dietary badges, promotion, links and Add/cart', async t => {
  const h = await mount(t, '/pizzas?q=Basil&tags=vegetarian,spicy');
  assertRequest(h.lists[0], 'pizza', 'Basil', 'vegetarian,spicy');
  await settle(h, [pizza]);
  const node = h.host.querySelector('main .card img').closest('.card');
  assert.match(node.textContent, /\$15\.99/);
  assert.match(node.textContent, /Pizza of the Day/);
  assert.deepEqual([...node.querySelectorAll('[data-dietary-badges] > span')].map(n =>
    n.textContent.replace(n.querySelector('[aria-hidden=true]').textContent, '').trim()),
    ['Vegetarian', 'Spicy']);
  const summary = node.querySelector('[role=img]');
  assert.ok(summary, 'real rating summary is mounted');
  assert.equal(summary.getAttribute('aria-label'), '4.5 out of 5 stars, 7 ratings');
  assert.deepEqual([...node.querySelectorAll('a')].map(n => n.getAttribute('href')), ['/product/71', '/product/71']);
  const add = [...node.querySelectorAll('button')].find(n => n.textContent === 'Add');
  await h.click(add);
  await h.click(add);
  const saved = JSON.parse(localStorage.getItem('planet-pizza-cart'));
  assert.equal(saved.length, 1);
  assert.equal(saved[0].product.id, pizza.id);
  assert.equal(saved[0].product.price_cents, 1599, 'persist base, not promotional price');
  assert.equal(saved[0].quantity, 2);
  assert.equal(h.search.get('q'), 'Basil');
  await h.go('/cart');
  assert.match(h.host.textContent, /Orbit basil pizza/);
  assert.match(h.host.textContent, /Total: \$25\.58/);
});

test('searched catalog does not leak q into independent persisted-cart restoration or Home requests', async t => {
  const h = await mount(t, '/pizzas?q=Basil&tags=spicy', {
    cart: [{ product: { ...pizza, price_cents: 1279 }, quantity: 2 }],
  });
  const catalog = h.lists.find(r => new URL(r.url, 'http://localhost').searchParams.has('q'));
  const restoration = h.lists.find(r => !new URL(r.url, 'http://localhost').searchParams.has('q'));
  assertRequest(catalog, 'pizza', 'Basil', 'spicy');
  assertRequest(restoration, 'pizza');
  await h.flush(() => restoration.resolve([pizza, other]));
  await settle(h, [pizza], catalog);
  const saved = JSON.parse(localStorage.getItem('planet-pizza-cart'));
  assert.equal(saved[0].quantity, 2);
  assert.equal(saved[0].product.price_cents, 1599);
  await h.go('/');
  const home = h.lists.at(-1);
  assertRequest(home, undefined);
  await h.flush(() => home.resolve([pizza, other, merch]));
  assert.match(h.host.textContent, /Orbit basil pizza/);
  assert.match(h.host.textContent, /Orbit embroidered patch/);
});

test('invalid shared search blocks catalog cards but allows independent cart base-price restoration', async t => {
  const h = await mount(t, '/pizzas?q%5B%5D=bad&tags=spicy', {
    cart: [{ product: { ...pizza, price_cents: 1 }, quantity: 2 }],
  });
  assert.equal(h.lists.length, 1, 'only the independent cart restore is requested');
  assertRequest(h.lists[0], 'pizza');
  assert.match(alerts(h), /Invalid search URL/);
  await h.flush(() => h.lists[0].resolve([pizza, other]));
  assert.deepEqual(names(h), [], 'restoration must not broaden the invalid catalog');
  assert.match(alerts(h), /Invalid search URL/);
  await h.type('  Basil  ');
  await h.tick(299);
  assert.equal(h.lists.length, 1);
  await h.tick(1);
  assertRequest(h.lists.at(-1), 'pizza', 'Basil', 'spicy');
  await settle(h, [pizza]);
  assert.equal(JSON.parse(localStorage.getItem('planet-pizza-cart'))[0].product.price_cents, 1599);
});

for (const clear of ['blank', 'button']) {
  test(`clearing an uncommitted draft with ${clear} does not create history or a ghost request`, async t => {
    const h = await mount(t, '/pizzas?tags=spicy&ref=a&ref=b');
    await settle(h, [pizza]);
    await h.type('Comet');
    await h.tick(299);
    if (clear === 'blank') await h.type(' ');
    else await h.click(h.button('Clear search'));
    assert.equal(h.input.value, '');
    await h.tick(1000);
    assert.equal(h.lists.length, 1);
    assert.equal(h.history.length, 1);
    assertNoQ(h);
    assert.deepEqual(h.search.getAll('ref'), ['a', 'b']);
    assert.equal(h.search.get('tags'), 'spicy');
    assert.deepEqual(names(h), [pizza.name]);
  });
}
