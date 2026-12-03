const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

// Install the browser environment before React's event system is imported.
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
const { MemoryRouter, useNavigate, useLocation } = require('react-router-dom');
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
      transformers: { before: [context => {
        const visit = node => {
          if (ts.isPropertyAccessExpression(node) && node.name.text === 'env' &&
              ts.isMetaProperty(node.expression)) return ts.factory.createObjectLiteralExpression();
          return ts.visitEachChild(node, visit, context);
        };
        return node => ts.visitNode(node, visit);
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
    App: load(path.join(src, 'App')).default,
    CartProvider: load(path.join(src, 'context', 'CartContext')).CartProvider,
    DailyPromotionProvider: load(path.join(src, 'context', 'DailyPromotionContext')).DailyPromotionProvider,
    ...load(path.join(src, 'context', 'FavouritesContext')),
    FavouritesPage: load(path.join(src, 'pages', 'FavouritesPage')).default,
  };
}
const production = loadProduction();
const KEY = 'planet-pizza-favourites-v1';
const NOTICE = 'Favourites cannot be saved in this browser; changes will last for this visit.';
const ERROR = 'Could not load favourites. Please try again.';
const pizza = {
  id: 1, sku: 'FAV-1', name: 'Orbit basil pizza', description: 'Basil transmission',
  category: 'pizza', price_cents: 1500, stock: 10, dietary_tags: ['vegetarian'],
  image_url: '/images/placeholder.svg', rating_average: 4.5, rating_count: 7,
};
const merch = { ...pizza, id: 2, sku: 'FAV-2', name: 'Comet patch', category: 'merch', dietary_tags: [] };
const soldOut = { ...pizza, id: 3, sku: 'FAV-3', name: 'Zero stock pizza', stock: 0 };
const catalogue = [pizza, merch, soldOut];
const envelope = productIds => JSON.stringify({ version: 1, productIds });
const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300, status,
  json: async () => body, text: async () => JSON.stringify(body),
});

async function mount(t, {
  entry = '/favourites', raw = null, strict = false, storageFailure, providerOnly = false, providerPage = false,
} = {}) {
  const storage = dom.window.localStorage;
  storage.clear();
  if (raw !== null) storage.setItem(KEY, raw);
  storage.setItem('planet-pizza-favourites-v2', envelope([44]));
  storage.setItem('unrelated-key', 'leave alone');
  storage.setItem('planet-pizza-orders', 'order sentinel');
  const priorFetch = globalThis.fetch;
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const prototype = Object.getPrototypeOf(storage);
  const getDescriptor = Object.getOwnPropertyDescriptor(prototype, 'getItem');
  const setDescriptor = Object.getOwnPropertyDescriptor(prototype, 'setItem');
  const writes = [];
  Object.defineProperty(prototype, 'getItem', { ...getDescriptor, value(key) {
    if (key === KEY && storageFailure === 'get') throw new dom.window.DOMException('Denied', 'SecurityError');
    return getDescriptor.value.call(this, key);
  } });
  Object.defineProperty(prototype, 'setItem', { ...setDescriptor, value(key, value) {
    writes.push({ key, value });
    if (key === KEY && storageFailure === 'set') throw new dom.window.DOMException('Full', 'QuotaExceededError');
    return setDescriptor.value.call(this, key, value);
  } });
  if (storageFailure === 'access') Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, get() { throw new dom.window.DOMException('Denied', 'SecurityError'); },
  });
  const requests = [];
  // Ignore AbortSignal deliberately: ownership, not a cooperative mock, must reject stale settlements.
  globalThis.fetch = (url, init = {}) => {
    if (url === '/api/pizza-of-the-day') return Promise.resolve(response({
      product: pizza, original_price_cents: 1500, discounted_price_cents: 1200,
      valid_date: new Date().toISOString().slice(0, 10),
    }));
    if (url.endsWith('/ratings')) return Promise.resolve(response({
      ratings: [], rating_average: 4.5, rating_count: 7,
    }));
    return new Promise((resolve, reject) => requests.push({
      url, init, resolve: (body, status) => resolve(response(body, status)), reject,
    }));
  };
  const host = document.createElement('div');
  document.body.append(host);
  let root, mounted = false, navigate, location, state;
  const flush = (fn = () => {}) => act(async () => {
    await fn();
    await new Promise(resolve => setImmediate(resolve));
  });
  function NavigationProbe() { navigate = useNavigate(); location = useLocation(); return null; }
  function StateProbe() {
    state = production.useFavourites();
    return React.createElement(React.Fragment, null,
      React.createElement('output', { 'data-selection': true }, JSON.stringify(state.productIds)),
      React.createElement('output', { 'data-count': true }, state.count));
  }
  async function render(url = entry) {
    root = createRoot(host);
    mounted = true;
    const { App, CartProvider, DailyPromotionProvider, FavouritesProvider } = production;
    const providerContents = React.createElement(FavouritesProvider, null,
      React.createElement(StateProbe), providerPage && React.createElement(production.FavouritesPage));
    const contents = providerPage
      ? React.createElement(DailyPromotionProvider, null, React.createElement(CartProvider, null, providerContents))
      : providerOnly ? providerContents
      : React.createElement(DailyPromotionProvider, null, React.createElement(CartProvider, null,
        React.createElement(App)));
    const tree = React.createElement(MemoryRouter, { initialEntries: [url] },
      React.createElement(NavigationProbe), contents);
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
      Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
      Object.defineProperty(prototype, 'getItem', getDescriptor);
      Object.defineProperty(prototype, 'setItem', setDescriptor);
      globalThis.fetch = priorFetch;
      storage.clear();
      host.remove();
    }
  });
  await render();
  return {
    host, requests, writes, flush, unmount,
    get state() { return state; },
    get location() { return location.pathname + location.search; },
    get lists() { return requests.filter(r => new URL(r.url, 'http://localhost').pathname === '/api/products'); },
    get saved() { return getDescriptor.value.call(storage, KEY); },
    read: key => getDescriptor.value.call(storage, key),
    go: url => flush(() => navigate(url)),
    reload: async () => { const url = location.pathname + location.search; await unmount(); await render(url); },
    click: node => flush(() => { assert.ok(node, 'requested control exists'); node.click(); }),
    button: text => [...host.querySelectorAll('button')].find(n => n.textContent === text),
    heart: (product, selected = false) => [...host.querySelectorAll('button')].find(n =>
      n.getAttribute('aria-label') === `${selected ? 'Remove' : 'Add'} ${product.name} ${selected ? 'from' : 'to'} favourites`),
    resolve: (products, request = requests.filter(r => new URL(r.url, 'http://localhost').pathname === '/api/products').at(-1)) =>
      flush(() => { assert.ok(request, 'catalogue request exists'); request.resolve(products); }),
  };
}
const cards = h => [...h.host.querySelectorAll('main .card img')].map(n => n.alt);
const alerts = h => [...h.host.querySelectorAll('[role=alert]')].map(n => n.textContent);
const statuses = h => [...h.host.querySelectorAll('[role=status]')].map(n => n.textContent);
function count(h, n) {
  const link = h.host.querySelector('header a[href="/favourites"]');
  assert.ok(link);
  assert.equal(link.textContent.replace(/\s+/g, ' ').trim(), `Favourites ${n}`);
  assert.equal(link.getAttribute('aria-current'), h.location === '/favourites' ? 'page' : null);
}
function fullRequest(request) {
  assert.equal(request.url, '/api/products', 'no category/tags/q, or per-ID fanout');
  assert.equal(request.init.method ?? 'GET', 'GET');
  assert.ok(request.init.signal instanceof AbortSignal);
}
function empty(h) {
  assert.match(h.host.querySelector('main').textContent, /No favourites yet\./);
  assert.deepEqual(cards(h), []);
  const link = [...h.host.querySelectorAll('main a')].find(n => n.textContent === 'Browse pizzas');
  assert.equal(link?.getAttribute('href'), '/pizzas');
  return link;
}
function control(h, product, selected) {
  const button = h.heart(product, selected);
  assert.ok(button, 'exact product-specific accessible name');
  assert.equal(button.tagName, 'BUTTON');
  assert.equal(button.type, 'button');
  assert.equal(button.getAttribute('aria-pressed'), String(selected));
  assert.equal(button.disabled, false);
  assert.equal(button.tabIndex, 0);
  assert.equal(button.closest('a, form'), null);
  assert.equal(button.querySelector('span').getAttribute('aria-hidden'), 'true');
  assert.equal(button.querySelector('span').textContent, selected ? '♥' : '♡');
  button.focus();
  assert.equal(document.activeElement, button);
  // DOM evidence only: native key activation and computed focus/layout are checked in a browser.
  assert.match(button.className, /focus-visible:outline-2/);
  assert.match(button.className, /focus-visible:outline-offset-2/);
  return button;
}

test('real home/menu/detail/favourites share accessible hearts without interfering with ordering', async t => {
  const h = await mount(t, { entry: '/' });
  await h.resolve(catalogue);
  count(h, 0);
  const cartBefore = h.read('planet-pizza-cart');
  const ordersBefore = h.read('planet-pizza-orders');
  await h.click(control(h, pizza, false));
  control(h, pizza, true);
  count(h, 1);
  assert.equal(h.location, '/');
  assert.equal(h.read('planet-pizza-cart'), cartBefore);
  assert.equal(h.read('planet-pizza-orders'), ordersBefore);
  const card = h.heart(pizza, true).closest('.card');
  assert.match(card.textContent, /\$15\.00/);
  assert.match(card.textContent, /Pizza of the Day/);
  assert.match(card.textContent, /Vegetarian/);
  assert.equal(card.querySelector('[role=img]').getAttribute('aria-label'), '4.5 out of 5 stars, 7 ratings');
  assert.ok([...card.querySelectorAll('a')].every(n => n.getAttribute('href') === '/product/1'));
  await h.click([...card.querySelectorAll('button')].find(n => n.textContent === 'Add'));
  assert.equal(JSON.parse(h.read('planet-pizza-cart'))[0].quantity, 1);
  await h.go('/pizzas?tags=vegetarian&q=Orbit');
  await h.resolve([pizza, soldOut]);
  control(h, pizza, true);
  await h.click(control(h, soldOut, false));
  control(h, soldOut, true);
  count(h, 2);
  await h.go('/merch');
  await h.resolve([merch]);
  await h.click(control(h, merch, false));
  control(h, merch, true);
  assert.equal(h.location, '/merch');
  count(h, 3);
  assert.equal(JSON.parse(h.read('planet-pizza-cart'))[0].quantity, 1);
  for (const product of [pizza, merch]) {
    await h.go(`/product/${product.id}`);
    await h.flush(() => h.requests.findLast(r => r.url === `/api/products/${product.id}`).resolve(product));
    const input = h.host.querySelector('#product-quantity');
    await h.flush(() => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, '3');
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    await h.click(control(h, product, true));
    control(h, product, false);
    assert.equal(input.value, '3');
    assert.equal(h.location, `/product/${product.id}`);
    await h.click(control(h, product, false));
    assert.equal(input.value, '3');
  }
  await h.click(h.button('Add to cart'));
  assert.equal(h.location, '/cart');
  assert.equal(JSON.parse(h.read('planet-pizza-cart')).find(line => line.product.id === merch.id).quantity, 3);
  await h.go('/favourites');
  fullRequest(h.lists.at(-1));
  await h.resolve([merch, soldOut, pizza]);
  assert.deepEqual(cards(h), [merch.name, soldOut.name, pizza.name]);
  assert.equal(h.host.querySelector('h1').textContent, 'Favourites');
  await h.click(control(h, pizza, true));
  assert.deepEqual(cards(h), [merch.name, soldOut.name]);
  count(h, 2);
  assert.equal(h.saved, envelope([3, 2]));
});

test('interactions persist IDs only across a complete App/provider unmount and remount', async t => {
  const h = await mount(t, { entry: '/merch', strict: true });
  for (const request of h.lists) await h.resolve([merch], request);
  await h.click(control(h, merch, false));
  assert.equal(h.saved, envelope([2]));
  const writes = h.writes.filter(w => w.key === KEY).length;
  await h.reload();
  count(h, 1);
  assert.equal(h.writes.filter(w => w.key === KEY).length, writes, 'remount does not rewrite storage');
  for (const request of h.lists.filter(r => !r.init.signal.aborted).slice(-1)) await h.resolve([merch], request);
  await h.click(control(h, merch, true));
  assert.equal(h.saved, envelope([]));
  count(h, 0);
  assert.equal(h.read('planet-pizza-favourites-v2'), envelope([44]));
  assert.equal(h.read('unrelated-key'), 'leave alone');
  assert.equal(h.read('planet-pizza-orders'), 'order sentinel');
});

for (const [label, raw] of [
  ['absent', null], ['corrupt JSON', '{bad'], ['null root', 'null'], ['scalar root', '1'],
  ['string root', '"hello"'], ['array root', '[1,2]'], ['unsupported version', '{"version":2,"productIds":[1]}'],
  ['missing version', '{"productIds":[1]}'], ['string version', '{"version":"1","productIds":[1]}'],
  ['missing IDs', '{"version":1}'], ['wrong IDs shape', '{"version":1,"productIds":{"0":1}}'],
]) {
  test(`StrictMode restores ${label} empty without destructive initialization, then deliberate toggle replaces only v1`, async t => {
    const h = await mount(t, { raw, strict: true, providerOnly: true });
    assert.deepEqual(h.state.productIds, []);
    assert.equal(h.state.count, 0);
    assert.equal(h.saved, raw);
    assert.equal(h.writes.length, 0);
    await h.flush(() => h.state.toggle(2));
    assert.equal(h.saved, envelope([2]));
    assert.deepEqual(h.writes.map(w => w.key), [KEY]);
    assert.equal(h.read('planet-pizza-favourites-v2'), envelope([44]));
    assert.equal(h.read('planet-pizza-orders'), 'order sentinel');
  });
}

test('valid envelope filters mixed IDs, deduplicates first occurrence and keeps positive safe-integer bounds', async t => {
  const raw = envelope([2, '1', null, 1.5, 0, -1, 2, 1, Number.MAX_SAFE_INTEGER,
    Number.MAX_SAFE_INTEGER + 1, true, {}, [], Number.MIN_VALUE]);
  const h = await mount(t, { raw, strict: true, providerOnly: true });
  assert.deepEqual(h.state.productIds, [2, 1, Number.MAX_SAFE_INTEGER]);
  assert.equal(h.state.count, 3);
  assert.equal(h.saved, raw, 'normalization is not an initialization write');
  assert.equal(h.writes.length, 0);
  await h.flush(() => h.state.toggle(1));
  assert.equal(h.saved, envelope([2, Number.MAX_SAFE_INTEGER]));
});

test('StrictMode rapid same/different-product toggles preserve current state with no updater side effects', async t => {
  const h = await mount(t, { providerOnly: true, strict: true });
  await h.flush(() => {
    h.state.toggle(1);
    h.state.toggle(2);
    h.state.toggle(1);
    h.state.toggle(3);
    h.state.toggle(3);
  });
  assert.deepEqual(h.state.productIds, [2]);
  assert.equal(h.state.count, 1);
  assert.equal(h.saved, envelope([2]));
  assert.deepEqual(h.writes.map(w => JSON.parse(w.value).productIds), [[1], [1, 2], [2], [2, 3], [2]]);
});

for (const failure of ['get', 'set']) {
  test(`favourites-only ${failure}Item failure is non-blocking and keeps App/header/page in-memory coherent`, async t => {
    const h = await mount(t, { entry: '/merch', storageFailure: failure, strict: true });
    for (const request of h.lists) await h.resolve([merch], request);
    await h.click(control(h, merch, false));
    count(h, 1);
    assert.deepEqual(statuses(h).filter(s => s === NOTICE), [NOTICE]);
    await h.go('/favourites');
    await h.resolve(catalogue);
    assert.deepEqual(cards(h), [merch.name]);
    count(h, 1);
    await h.click(control(h, merch, true));
    empty(h);
    count(h, 0);
    assert.deepEqual(alerts(h), []);
    assert.deepEqual(statuses(h), [NOTICE]);
    assert.equal(h.saved, null);
    assert.equal(h.read('planet-pizza-orders'), 'order sentinel');
  });
}

test('whole localStorage property denial is contained by the real favourites provider (not CartContext)', async t => {
  const h = await mount(t, { providerOnly: true, storageFailure: 'access', strict: true });
  assert.equal(h.state.persistenceUnavailable, true);
  await h.flush(() => { h.state.toggle(1); h.state.toggle(2); });
  assert.deepEqual(h.state.productIds, [1, 2]);
  assert.equal(h.host.querySelector('[data-count]').textContent, '2');
  assert.equal(h.state.persistenceUnavailable, true, 'the real Layout renders the flag as a notice in App cases');
  assert.equal(h.saved, null);
});

test('zero-ID favourites is immediately empty, never fetches catalogue, and Browse pizzas actually navigates', async t => {
  const h = await mount(t, { strict: true });
  count(h, 0);
  assert.equal(h.lists.length, 0);
  const link = empty(h);
  assert.deepEqual(statuses(h), []);
  await h.click(link);
  assert.equal(h.location, '/pizzas');
  assert.ok(h.lists.every(r => r.url === '/api/products?category=pizza'));
});

test('only current complete catalogue prunes unknown IDs; filtered menus cannot reconcile; catalogue order wins', async t => {
  const h = await mount(t, { entry: '/pizzas?tags=vegetarian&q=Orbit', raw: envelope([999, 2, 1, 2]) });
  count(h, 3);
  await h.resolve([pizza]);
  count(h, 3);
  assert.equal(h.saved, envelope([999, 2, 1, 2]));
  await h.go('/favourites');
  count(h, 3);
  assert.deepEqual(statuses(h), ['Loading favourites…']);
  assert.doesNotMatch(h.host.querySelector('main').textContent, /No favourites yet/);
  fullRequest(h.lists.at(-1));
  await h.resolve([pizza, soldOut, merch]);
  assert.deepEqual(cards(h), [pizza.name, merch.name]);
  assert.equal(h.saved, envelope([2, 1]));
  count(h, 2);
  assert.ok(h.requests.every(r => !/\/products\/\d/.test(r.url)), 'no unknown or known per-ID fanout');
  const requests = h.lists.length;
  await h.click(control(h, merch, true));
  await h.click(control(h, pizza, true));
  empty(h);
  count(h, 0);
  assert.equal(h.saved, envelope([]));
  assert.equal(h.lists.length, requests, 'removing final card is immediate, not another fetch');
});

test('all-unknown successful resolution reconciles storage/count to the same empty state', async t => {
  const h = await mount(t, { raw: envelope([888, 999]), strict: true });
  count(h, 2);
  assert.ok(h.lists.length >= 1);
  h.lists.forEach(fullRequest);
  const active = h.lists.filter(r => !r.init.signal.aborted);
  assert.equal(active.length, 1, 'allow StrictMode replay but only one current request');
  await h.resolve(catalogue, active[0]);
  empty(h);
  count(h, 0);
  assert.equal(h.saved, envelope([]));
});

for (const failure of ['HTTP', 'transport']) {
  test(`${failure} failure retains IDs/count/storage and Retry favourites makes a fresh full request`, async t => {
    const raw = envelope([999, 2]);
    const h = await mount(t, { raw });
    const old = h.lists.at(-1);
    await h.flush(() => failure === 'HTTP' ? old.resolve({ error: 'Unavailable' }, 503) : old.reject(new TypeError('Offline')));
    assert.deepEqual(alerts(h), [ERROR]);
    count(h, 2);
    assert.equal(h.saved, raw);
    assert.equal(h.writes.filter(w => w.key === KEY).length, 0);
    assert.doesNotMatch(h.host.querySelector('main').textContent, /No favourites yet/);
    const retry = h.button('Retry favourites');
    assert.equal(retry.type, 'button');
    await h.click(retry);
    const current = h.lists.at(-1);
    assert.notEqual(current, old);
    assert.equal(old.init.signal.aborted, true);
    fullRequest(current);
    assert.deepEqual(alerts(h), []);
    assert.deepEqual(statuses(h), ['Loading favourites…']);
    await h.resolve(catalogue, current);
    assert.deepEqual(cards(h), [merch.name]);
    count(h, 1);
    assert.equal(h.saved, envelope([2]));
  });
}

for (const outcome of ['success', 'HTTP failure', 'transport failure']) {
  for (const lifetime of ['route exit', 'unmount', 'new retry']) {
    test(`abort-ignoring old ${outcome} after ${lifetime} cannot publish/prune/overwrite current state`, async t => {
      const raw = envelope([1, 999]);
      const h = await mount(t, { raw });
      const old = h.lists.at(-1);
      if (lifetime === 'unmount') await h.unmount();
      else {
        await h.go('/merch');
        if (lifetime === 'new retry') {
          await h.go('/favourites');
          await h.flush(() => h.lists.at(-1).reject(new TypeError('Current failure')));
          await h.click(h.button('Retry favourites'));
          await h.resolve([pizza, { ...merch, id: 999 }]);
          assert.deepEqual(cards(h), [pizza.name, merch.name]);
        }
      }
      assert.equal(old.init.signal.aborted, true);
      const before = h.host.innerHTML;
      const saved = h.saved;
      const writes = h.writes.filter(w => w.key === KEY).length;
      await h.flush(() => {
        if (outcome === 'success') old.resolve([]);
        else if (outcome === 'HTTP failure') old.resolve({ error: 'Stale' }, 500);
        else old.reject(new TypeError('Stale transport'));
      });
      assert.equal(h.host.innerHTML, before, 'stale results/errors cannot resurrect or replace content');
      assert.equal(h.saved, saved);
      assert.equal(h.writes.filter(w => w.key === KEY).length, writes);
      assert.deepEqual(alerts(h), []);
      if (lifetime !== 'unmount') count(h, 2);
    });
  }
}

for (const outcome of ['success', 'HTTP failure', 'transport failure']) {
  for (const phase of ['pending retry', 'newer error']) {
    test(`StrictMode old ${outcome} cannot overwrite ${phase}, nor prune IDs`, async t => {
      const raw = envelope([1, 999]);
      const h = await mount(t, { raw, strict: true });
      const old = h.lists.find(r => r.init.signal.aborted);
      const current = h.lists.find(r => !r.init.signal.aborted);
      assert.ok(old && current);
      await h.flush(() => current.reject(new TypeError('Current error')));
      await h.click(h.button('Retry favourites'));
      const retry = h.lists.at(-1);
      assert.deepEqual(statuses(h), ['Loading favourites…']);
      if (phase === 'newer error') await h.flush(() => retry.reject(new TypeError('Newer error')));
      await h.flush(() => {
        if (outcome === 'success') old.resolve([]);
        else if (outcome === 'HTTP failure') old.resolve({ error: 'Stale' }, 500);
        else old.reject(new TypeError('Stale transport'));
      });
      assert.deepEqual(statuses(h), phase === 'pending retry' ? ['Loading favourites…'] : []);
      assert.deepEqual(alerts(h), phase === 'pending retry' ? [] : [ERROR]);
      count(h, 2);
      assert.equal(h.saved, raw);
    });
  }
}

test('pending reconciliation uses latest shared IDs, and new known selections reuse the loaded catalogue', async t => {
  // A consumer driver reaches same-visit changes while the real provider/page is loading.
  const h = await mount(t, { providerPage: true, raw: envelope([1, 999]), strict: true });
  const request = h.lists.at(-1);
  fullRequest(request);
  await h.flush(() => { h.state.toggle(1); h.state.toggle(2); });
  assert.equal(h.saved, envelope([999, 2]));
  await h.flush(() => request.resolve(catalogue));
  assert.equal(h.saved, envelope([2]));
  assert.equal(h.state.count, 1);
  assert.deepEqual([...h.host.querySelectorAll('.card img')].map(n => n.alt), [merch.name]);
  const requests = h.lists.length;
  await h.flush(() => h.state.toggle(3));
  assert.deepEqual([...h.host.querySelectorAll('.card img')].map(n => n.alt), [merch.name, soldOut.name]);
  assert.equal(h.state.count, 2);
  assert.equal(h.lists.length, requests);
  assert.equal(h.saved, envelope([2, 3]));
});
