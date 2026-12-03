const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

// Install the DOM before react-dom so React installs its browser event system.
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
const product = (id, name, dietary_tags, category = 'pizza') => ({
  id, sku: `TEST-${id}`, name, description: 'Synthetic recipe, not seed data',
  price_cents: 1000 + id, category, image_url: '/images/placeholder.svg', stock: 20, dietary_tags,
  rating_average: null, rating_count: 0,
});
const plain = product(1, 'Plain test pizza', []);
const veggie = product(2, 'Dairy test pizza', ['vegetarian']);
const hot = product(3, 'Hot dairy test pizza', ['vegetarian', 'spicy']);
const vegan = product(4, 'Verified vegan test pizza', ['vegetarian', 'vegan']);
const triple = product(5, 'Verified hot vegan test pizza', ['vegetarian', 'vegan', 'spicy']);
const merch = product(6, 'Test patch', [], 'merch');
const pizzas = [plain, veggie, hot, vegan, triple];
const catalog = [...pizzas, merch];
const promotion = () => ({
  product: triple, original_price_cents: triple.price_cents, discounted_price_cents: 804,
  valid_date: new Date().toISOString().slice(0, 10),
});

async function mount(t, url = '/pizzas', { cart = [], strict = false } = {}) {
  const priorFetch = globalThis.fetch;
  const requests = [];
  const promotionRequests = [];
  const response = (status, body) => ({
    ok: status >= 200 && status < 300, status,
    json: async () => body, text: async () => JSON.stringify(body),
  });
  globalThis.fetch = (url, init = {}) => {
    if (url === '/api/pizza-of-the-day') {
      promotionRequests.push({ url, init });
      return Promise.resolve(response(200, promotion()));
    }
    return new Promise((resolve, reject) => requests.push({
      url, init, resolve: (body, status = 200) => resolve(response(status, body)), reject,
    }));
  };
  localStorage.clear();
  localStorage.setItem('planet-pizza-cart', JSON.stringify(cart));
  const host = document.createElement('div');
  document.body.append(host);
  let root;
  let navigate;
  let location;
  let action;
  function Probe() {
    navigate = useNavigate();
    location = useLocation();
    action = useNavigationType();
    return null;
  }
  const flush = (fn = () => {}) => act(async () => {
    await fn();
    await new Promise(resolve => setImmediate(resolve));
  });
  async function render(entry) {
    root = createRoot(host);
    const { App, CartProvider, DailyPromotionProvider } = production;
    const tree = React.createElement(MemoryRouter, { initialEntries: [entry] },
      React.createElement(DailyPromotionProvider, null, React.createElement(CartProvider, null,
        React.createElement(Probe), React.createElement(App))));
    await flush(() => root.render(strict ? React.createElement(React.StrictMode, null, tree) : tree));
  }
  t.after(async () => {
    try {
      await flush(() => root.unmount());
      await flush(() => requests.forEach(r => r.reject(new DOMException('Fixture disposed', 'AbortError'))));
    } finally {
      host.remove();
      localStorage.clear();
      globalThis.fetch = priorFetch;
      assert.equal(document.body.children.length, 0, 'fixture DOM removed');
    }
  });
  await render(url);
  return {
    host, requests, promotionRequests, flush,
    get location() { return location.pathname + location.search; },
    get search() { return new URLSearchParams(location.search); },
    get action() { return action; },
    get lists() { return requests.filter(r => new URL(r.url, 'http://localhost').pathname === '/api/products'); },
    text: () => host.textContent,
    button: name => [...host.querySelectorAll('button')].find(b => b.textContent === name),
    click: node => {
      assert.ok(node, 'click target exists');
      return flush(() => node.click());
    },
    go: to => flush(() => navigate(to)),
    reload: async () => {
      const current = location.pathname + location.search;
      await flush(() => root.unmount());
      await render(current);
    },
  };
}

function assertRequest(request, category, tags = null) {
  assert.ok(request, 'catalog request exists');
  const query = new URL(request.url, 'http://localhost').searchParams;
  assert.deepEqual([...query], [['category', category], ...(tags === null ? [] : [['tags', tags]])]);
}
function assertChips(h, selected = [], disabled = false) {
  assert.equal(h.host.querySelector('fieldset legend').textContent, 'Dietary filters');
  for (const name of ['Vegetarian', 'Vegan', 'Spicy']) {
    const button = h.button(name);
    assert.ok(button, `${name} has a visible accessible name`);
    assert.equal(button.type, 'button');
    assert.equal(button.disabled, disabled);
    assert.equal(button.getAttribute('aria-pressed'), String(selected.includes(name)));
    assert.equal(button.hasAttribute('aria-hidden'), false);
  }
}
function assertResults(h, expected) {
  assert.deepEqual([...h.host.querySelectorAll('main .card img')].map(img => img.alt), expected.map(p => p.name));
  assert.equal(h.host.querySelector('main [role=alert]'), null);
  assert.equal(h.host.querySelector('main [role=status]'), null);
}
function card(h, p) {
  const img = [...h.host.querySelectorAll('main .card img')].find(img => img.alt === p.name);
  assert.ok(img, `card for ${p.name}`);
  return img.closest('.card');
}
async function settle(h, products, request = h.lists.at(-1)) {
  await h.flush(() => request.resolve(products));
  assertResults(h, products);
}

test('real cards expose all icon/text badges, promotion, base price, links and working Add; no tags/merch have none', async t => {
  const h = await mount(t);
  assertChips(h);
  assertRequest(h.lists[0], 'pizza');
  await settle(h, pizzas);
  for (const p of pizzas) {
    const node = card(h, p);
    const icons = [...node.querySelectorAll('[data-dietary-badges] [aria-hidden=true]')];
    assert.equal(icons.length, p.dietary_tags.length, p.name);
    assert.deepEqual(icons.map(icon => icon.parentElement.textContent.replace(icon.textContent, '').trim()),
      p.dietary_tags.map(tag => tag[0].toUpperCase() + tag.slice(1)));
    icons.forEach(icon => assert.ok(icon.textContent.trim(), 'decorative icon is visible text, hidden from AT'));
    assert.ok(node.textContent.includes(`$${(p.price_cents / 100).toFixed(2)}`), 'base price retained');
    assert.deepEqual([...node.querySelectorAll('a')].map(a => a.getAttribute('href')),
      [`/product/${p.id}`, `/product/${p.id}`]);
    assert.equal(node.textContent.includes('Pizza of the Day'), p.id === triple.id);
  }
  await h.click([...card(h, triple).querySelectorAll('button')].find(b => b.textContent === 'Add'));
  const saved = JSON.parse(localStorage.getItem('planet-pizza-cart'));
  assert.equal(saved[0].product.id, triple.id);
  assert.equal(saved[0].product.price_cents, triple.price_cents);
  assert.equal(saved[0].quantity, 1);
  await h.go('/cart');
  assert.match(h.text(), /Verified hot vegan test pizza/);
  assert.match(h.text(), /Total: \$8\.04/);
  await h.go('/merch?tags=vegan');
  assertRequest(h.lists.at(-1), 'merch');
  await settle(h, [merch]);
  assert.equal(h.host.querySelector('fieldset'), null);
  assert.equal(card(h, merch).querySelector('[data-dietary-badges]'), null);
  assert.doesNotMatch(card(h, merch).textContent, /Vegetarian|Vegan|Spicy|Pizza of the Day/);
});

test('deep link deduplicates canonical AND transport; toggle/clear push history, preserve unrelated keys and reload', async t => {
  const initial = '/pizzas?campaign=earth&tags=spicy%2Cvegetarian%2Cspicy&campaign=mars';
  const h = await mount(t, initial);
  assertChips(h, ['Vegetarian', 'Spicy']);
  assertRequest(h.lists.at(-1), 'pizza', 'vegetarian,spicy');
  await settle(h, [hot, triple]);
  await h.click(h.button('Vegan'));
  assertChips(h, ['Vegetarian', 'Vegan', 'Spicy']);
  assert.equal(h.action, 'PUSH');
  assert.deepEqual(h.search.getAll('tags'), ['vegetarian,vegan,spicy']);
  assert.deepEqual(h.search.getAll('campaign'), ['earth', 'mars']);
  assertRequest(h.lists.at(-1), 'pizza', 'vegetarian,vegan,spicy');
  await settle(h, [triple]);
  await h.click(h.button('Spicy'));
  assertRequest(h.lists.at(-1), 'pizza', 'vegetarian,vegan');
  assertChips(h, ['Vegetarian', 'Vegan']);
  await settle(h, [vegan, triple]);
  await h.reload();
  assertRequest(h.lists.at(-1), 'pizza', 'vegetarian,vegan');
  assertChips(h, ['Vegetarian', 'Vegan']);
  await settle(h, [vegan, triple]);
  await h.click(h.button('Clear filters'));
  assert.equal(h.action, 'PUSH');
  assert.equal(h.search.has('tags'), false);
  assert.deepEqual(h.search.getAll('campaign'), ['earth', 'mars']);
  assertChips(h);
  assertRequest(h.lists.at(-1), 'pizza');
  await settle(h, pizzas);
  await h.go(-1);
  assert.equal(h.action, 'POP');
  assertChips(h, ['Vegetarian', 'Vegan']);
  assertRequest(h.lists.at(-1), 'pizza', 'vegetarian,vegan');
  await settle(h, [vegan, triple]);
  await h.go(1);
  assertChips(h);
  assertRequest(h.lists.at(-1), 'pizza');
  await settle(h, pizzas);
  assert.equal(h.button('Clear filters'), undefined);
});

for (const query of ['', '?tags=', '?campaign=earth']) {
  test(`absent/empty tags show the unfiltered pizza menu: ${query || '(absent)'}`, async t => {
    const h = await mount(t, `/pizzas${query}`);
    assertRequest(h.lists[0], 'pizza');
    assertChips(h);
    await settle(h, pizzas);
    assert.equal(h.button('Clear filters'), undefined);
  });
}

const invalidQueries = [
  'tags=unknown', 'tags=vegetarian,unknown', 'tags=Vegetarian',
  'tags=%20vegetarian', 'tags=vegetarian%20', 'tags=vegetarian+',
  'tags=vegetarian,', 'tags=,vegetarian', 'tags=,', 'tags=vegetarian,,spicy',
  'tags=vegetarian&tags=spicy', 'tags=vegan&tags=vegan', 'tags=&tags=',
  'tags[]=vegetarian', 'tags[0]=vegetarian', 'tags[name]=vegan',
  'tags=vegetarian&tags[x]=spicy', 'tags[__proto__]=vegetarian',
  'tags[constructor][prototype]=vegan',
];
for (const query of invalidQueries) {
  test(`invalid shared URL blocks catalog and clears recoverably: ${query}`, async t => {
    const h = await mount(t, `/pizzas?campaign=earth&${query}&campaign=mars`);
    assert.equal(h.lists.length, 0, 'invalid URL never requests a broadened catalog');
    assert.equal(h.promotionRequests.length, 1, 'independent promotion provider is still allowed to load');
    assertChips(h, [], true);
    assert.match(h.host.querySelector('main [role=alert]').textContent, /Invalid dietary filters/);
    assert.equal(h.host.querySelector('main [role=status]'), null);
    assert.equal(h.host.querySelector('main .card'), null);
    for (const name of ['Vegetarian', 'Vegan', 'Spicy']) await h.click(h.button(name));
    assert.equal(h.lists.length, 0, 'disabled toggles cannot accidentally recover by dropping invalid tokens');
    await h.click(h.button('Clear filters'));
    assert.deepEqual([...h.search], [['campaign', 'earth'], ['campaign', 'mars']]);
    assert.equal(h.action, 'PUSH');
    assertChips(h);
    assertRequest(h.lists[0], 'pizza');
    await settle(h, pizzas);
    await h.go(-1);
    assertChips(h, [], true);
    assert.match(h.text(), /Invalid dietary filters/);
    assert.equal(h.lists.length, 1, 'Back to invalid selection does not fetch');
    await h.go(1);
    assertChips(h);
    assertRequest(h.lists.at(-1), 'pizza');
    await settle(h, pizzas);
  });
}

test('legacy cart restoration is an independent unfiltered request even on an invalid shared menu URL', async t => {
  const { dietary_tags, ...oldPizza } = plain;
  const { dietary_tags: unused, ...oldMerch } = merch;
  const h = await mount(t, '/pizzas?tags=unknown&campaign=earth', {
    cart: [{ product: { ...oldPizza, price_cents: 1 }, quantity: 2 }, { product: oldMerch, quantity: 1 }],
  });
  assert.match(h.text(), /Invalid dietary filters/);
  assert.equal(h.lists.length, 1, 'only CartProvider base restoration, not the invalid menu');
  assertRequest(h.lists[0], 'pizza');
  await h.flush(() => h.lists[0].resolve(pizzas));
  assert.equal(h.host.querySelector('main .card'), null, 'cart response cannot populate invalid menu');
  await h.go('/cart?tags=vegan');
  assert.equal(h.lists.length, 1);
  assert.match(h.text(), /Plain test pizza/);
  assert.match(h.text(), /Test patch/);
  assert.match(h.text(), /Total: \$30\.08/);
  assert.deepEqual([...h.host.querySelectorAll('main input')].map(input => input.value), ['2', '1']);
  const saved = JSON.parse(localStorage.getItem('planet-pizza-cart'));
  assert.equal(saved.length, 2, 'legacy snapshots are not discarded');
  assert.equal(saved[0].product.price_cents, plain.price_cents);
  assert.equal(saved[1].quantity, 1);
});

test('valid menu filters do not leak into simultaneous legacy cart base-price restoration', async t => {
  const { dietary_tags, ...oldPizza } = plain;
  const h = await mount(t, '/pizzas?tags=vegan', {
    cart: [{ product: { ...oldPizza, price_cents: 1 }, quantity: 2 }],
  });
  assert.equal(h.lists.length, 2);
  const menu = h.lists.find(r => new URL(r.url, 'http://localhost').searchParams.has('tags'));
  const restore = h.lists.find(r => !new URL(r.url, 'http://localhost').searchParams.has('tags'));
  assertRequest(menu, 'pizza', 'vegan');
  assertRequest(restore, 'pizza');
  await settle(h, [vegan, triple], menu);
  await h.flush(() => restore.resolve(pizzas));
  assertResults(h, [vegan, triple]);
  await h.go('/cart');
  assert.match(h.text(), /Plain test pizza/);
  assert.match(h.text(), /Total: \$20\.02/);
  assert.equal(h.host.querySelector('main input').value, '2');
  assert.equal(JSON.parse(localStorage.getItem('planet-pizza-cart'))[0].product.price_cents, plain.price_cents);
});

test('toggling the last selected chip off removes tags and pushes navigable unfiltered state', async t => {
  const h = await mount(t, '/pizzas?tags=vegetarian&campaign=earth');
  await settle(h, [veggie, hot, vegan, triple]);
  await h.click(h.button('Vegetarian'));
  assertChips(h);
  assert.deepEqual([...h.search], [['campaign', 'earth']]);
  assert.equal(h.action, 'PUSH');
  assertRequest(h.lists.at(-1), 'pizza');
  await settle(h, pizzas);
  await h.go(-1);
  assertChips(h, ['Vegetarian']);
  assertRequest(h.lists.at(-1), 'pizza', 'vegetarian');
  await settle(h, [veggie, hot, vegan, triple]);
});

test('loading, API failure, invalid URL and successful empty result are distinct; empty Clear restores menu', async t => {
  const h = await mount(t, '/pizzas?tags=vegan&campaign=earth');
  assert.match(h.host.querySelector('main [role=status]').textContent, /Scanning/);
  assert.equal(h.host.querySelector('main [role=alert]'), null);
  await h.flush(() => h.lists[0].resolve({ error: 'Catalog unavailable' }, 503));
  assert.match(h.host.querySelector('main [role=alert]').textContent, /Failed to load:.*Catalog unavailable/);
  assert.equal(h.host.querySelector('main [role=status]'), null);
  assert.doesNotMatch(h.text(), /No pizzas match|Invalid dietary filters/);
  await h.click(h.button('Spicy'));
  assert.match(h.host.querySelector('main [role=status]').textContent, /Scanning/);
  assert.equal(h.host.querySelector('main [role=alert]'), null);
  await h.flush(() => h.lists.at(-1).resolve([]));
  assert.match(h.host.querySelector('main [role=status]').textContent, /No pizzas match these filters.*clearing/);
  assert.equal(h.host.querySelector('main [role=alert]'), null);
  assert.equal([...h.host.querySelectorAll('button')].filter(b => b.textContent === 'Clear filters').length, 1);
  await h.click(h.button('Clear filters'));
  assert.equal(h.search.get('campaign'), 'earth');
  assertRequest(h.lists.at(-1), 'pizza');
  await settle(h, pizzas);
  await h.go('/pizzas?tags=unknown');
  assert.match(h.host.querySelector('main [role=alert]').textContent, /Invalid dietary filters/);
  assert.equal(h.host.querySelector('main [role=status]'), null);
});

test('unfiltered zero inventory still has a working Clear action; empty merch is not dietary empty state', async t => {
  const h = await mount(t);
  await h.flush(() => h.lists[0].resolve([]));
  assert.match(h.text(), /No pizzas match these filters/);
  await h.click(h.button('Clear filters'));
  assert.equal(h.search.has('tags'), false);
  assert.equal(h.action, 'PUSH');
  await h.go('/merch?tags=unknown');
  assertRequest(h.lists.at(-1), 'merch');
  await h.flush(() => h.lists.at(-1).resolve([]));
  assert.match(h.text(), /No merchandise is available/);
  assert.doesNotMatch(h.text(), /Invalid dietary|No pizzas match/);
  assert.equal(h.button('Clear filters'), undefined);
});

test('rapid AND toggles ignore obsolete successes, transport failures and HTTP errors even when fetch ignores abort', async t => {
  const h = await mount(t);
  const none = h.lists.at(-1);
  await h.click(h.button('Vegetarian'));
  const one = h.lists.at(-1);
  await h.click(h.button('Spicy'));
  const two = h.lists.at(-1);
  await h.click(h.button('Vegan'));
  const three = h.lists.at(-1);
  assertRequest(one, 'pizza', 'vegetarian');
  assertRequest(two, 'pizza', 'vegetarian,spicy');
  assertRequest(three, 'pizza', 'vegetarian,vegan,spicy');
  for (const r of [none, one, two]) assert.equal(r.init.signal.aborted, true);
  assert.equal(three.init.signal.aborted, false);
  await settle(h, [triple], three);
  await h.flush(() => {
    none.resolve(pizzas);
    one.reject(new Error('Obsolete transport failure'));
    two.resolve({ error: 'Obsolete HTTP failure' }, 500);
  });
  assertResults(h, [triple]);
  assertChips(h, ['Vegetarian', 'Vegan', 'Spicy']);
});

for (const late of ['success', 'failure']) {
  test(`navigation through invalid URL and back to the same selection discards obsolete ${late}`, async t => {
    const h = await mount(t, '/pizzas?tags=vegan');
    const old = h.lists[0];
    await h.go('/pizzas?tags=vegan,unknown');
    assert.equal(h.lists.length, 1, 'invalid navigation never starts a catalog request');
    assert.equal(old.init.signal.aborted, true);
    assertChips(h, [], true);
    assert.match(h.text(), /Invalid dietary filters/);
    await h.go(-1);
    const fresh = h.lists.at(-1);
    assert.notEqual(fresh, old, 'returning to the same key starts fresh work');
    assertRequest(fresh, 'pizza', 'vegan');
    await settle(h, [vegan, triple], fresh);
    await h.flush(() => late === 'success' ? old.resolve([plain]) : old.reject(new Error('Old same-key failure')));
    assertResults(h, [vegan, triple]);
    assertChips(h, ['Vegan']);
  });

  test(`clear and Back/Forward cannot be overwritten by obsolete ${late}`, async t => {
    const h = await mount(t, '/pizzas?tags=vegetarian&campaign=earth');
    const old = h.lists.at(-1);
    await h.click(h.button('Clear filters'));
    const cleared = h.lists.at(-1);
    assert.equal(old.init.signal.aborted, true);
    await settle(h, pizzas, cleared);
    await h.flush(() => late === 'success' ? old.resolve([veggie]) : old.reject(new Error('Old filter failed')));
    assertResults(h, pizzas);
    await h.go(-1);
    const back = h.lists.at(-1);
    assertRequest(back, 'pizza', 'vegetarian');
    await h.go(1);
    const forward = h.lists.at(-1);
    assert.equal(back.init.signal.aborted, true);
    await settle(h, pizzas, forward);
    await h.flush(() => late === 'success' ? back.resolve([veggie]) : back.resolve({ error: 'Old Back failed' }, 500));
    assertResults(h, pizzas);
    assertChips(h);
    assert.equal(h.search.get('campaign'), 'earth');
  });
}

for (const late of ['success', 'failure']) {
  test(`pizza/merch switches isolate obsolete ${late} and home no-argument caller remains unfiltered`, async t => {
    const h = await mount(t, '/pizzas?tags=vegan');
    const pizza = h.lists.at(-1);
    await h.go('/merch?tags=unknown');
    const merchandise = h.lists.at(-1);
    assertRequest(merchandise, 'merch');
    assert.equal(pizza.init.signal.aborted, true);
    await settle(h, [merch], merchandise);
    await h.flush(() => late === 'success' ? pizza.resolve([vegan]) : pizza.reject(new Error('Old pizza failed')));
    assertResults(h, [merch]);
    assert.equal(h.host.querySelector('fieldset'), null);
    await h.go('/pizzas?tags=spicy');
    const currentPizza = h.lists.at(-1);
    await h.go('/merch');
    const oldMerch = h.lists.at(-1);
    await h.go('/pizzas?tags=vegetarian');
    const latest = h.lists.at(-1);
    assertRequest(latest, 'pizza', 'vegetarian');
    await settle(h, [veggie, hot, vegan, triple], latest);
    await h.flush(() => {
      currentPizza.resolve([hot]);
      if (late === 'success') oldMerch.resolve([merch]);
      else oldMerch.resolve({ error: 'Old merch failed' }, 503);
    });
    assertResults(h, [veggie, hot, vegan, triple]);
    await h.go('/?tags=vegan');
    assert.equal(h.lists.at(-1).url, '/api/products', 'home retains its no-argument caller');
    await h.flush(() => h.lists.at(-1).resolve(catalog));
    assert.equal(h.host.querySelector('fieldset'), null);
    assert.match(h.text(), /They came for the pizza/);
    assert.deepEqual([...h.host.querySelectorAll('main .grid .card img')].map(img => img.alt),
      catalog.slice(0, 4).map(p => p.name));
  });
}

test('StrictMode discarded mount and unmount requests are aborted and stale settlements are harmless', async t => {
  const h = await mount(t, '/pizzas?tags=vegan', { strict: true });
  assert.equal(h.lists.length, 2);
  assert.equal(h.lists[0].init.signal.aborted, true);
  await settle(h, [vegan, triple], h.lists[1]);
  await h.flush(() => h.lists[0].resolve(pizzas));
  assertResults(h, [vegan, triple]);
  await h.click(h.button('Spicy'));
  const pending = h.lists.at(-1);
  await h.go('/cart');
  assert.equal(pending.init.signal.aborted, true);
  await h.flush(() => pending.reject(new Error('Settled after unmount')));
  assert.match(h.text(), /Your cargo bay is empty/);
  assert.equal(h.host.querySelector('main [role=alert]'), null);
});
