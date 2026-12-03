const assert = require('node:assert/strict');
const { test, after } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');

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
const { MemoryRouter, useNavigate } = require('react-router-dom');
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
  id: 1, sku: 'RATING-1', name: 'Test pizza', description: 'Original recipe', category: 'pizza',
  price_cents: 1500, stock: 10, dietary_tags: ['vegetarian'], image_url: '/images/placeholder.svg',
  rating_average: 4, rating_count: 21,
};
const unrated = { ...pizza, id: 2, name: 'Unrated pizza', rating_average: null, rating_count: 0 };
const merch = { ...unrated, id: 3, name: 'Test patch', category: 'merch', dietary_tags: [] };
const rating = (id, extra = {}) => ({
  id, product_id: 1, stars: 4, display_name: `Reviewer ${id}`, comment: `Review ${id}`,
  created_at: `2026-12-01T10:00:${String(id % 60).padStart(2, '0')}.000Z`, ...extra,
});
const summary = { rating_average: 4, rating_count: 21 };
const response = (body, status = 200) => ({
  ok: status >= 200 && status < 300, status,
  json: async () => body, text: async () => JSON.stringify(body),
});

async function mount(t, entry = '/product/1') {
  const priorFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = (url, init = {}) => {
    if (url === '/api/pizza-of-the-day') return Promise.resolve(response({
      product: pizza, original_price_cents: 1500, discounted_price_cents: 1200,
      valid_date: new Date().toISOString().slice(0, 10),
    }));
    return new Promise((resolve, reject) => requests.push({
      url, init, resolve: (body, status) => resolve(response(body, status)), reject,
    }));
  };
  localStorage.clear();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const flush = (fn = () => {}) => act(async () => {
    await fn();
    await new Promise(resolve => setImmediate(resolve));
  });
  let navigate;
  function Probe() { navigate = useNavigate(); return null; }
  const { App, CartProvider, DailyPromotionProvider } = production;
  await flush(() => root.render(React.createElement(MemoryRouter, { initialEntries: [entry] },
    React.createElement(DailyPromotionProvider, null, React.createElement(CartProvider, null,
      React.createElement(Probe), React.createElement(App))))));
  t.after(async () => {
    await flush(() => root.unmount());
    host.remove();
    localStorage.clear();
    globalThis.fetch = priorFetch;
  });
  return {
    host, requests, flush,
    go: url => flush(() => navigate(url)),
    request: (url, method = 'GET') => requests.filter(r => r.url === url && (r.init.method ?? 'GET') === method).at(-1),
    button: text => [...host.querySelectorAll('button')].find(node => node.textContent === text),
    click: node => flush(() => { assert.ok(node); node.click(); }),
    input: (selector, value) => flush(() => {
      const node = host.querySelector(selector);
      const prototype = node.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, 'value').set.call(node, value);
      node.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    }),
    submit: () => flush(() => host.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }))),
  };
}
async function loadDetail(h, product = pizza) {
  await h.flush(() => h.request(`/api/products/${product.id}`).resolve(product));
}
const reviewList = h => [...h.host.querySelectorAll('ul[aria-label="Recent ratings"] > li')];

test('real menu cards show accessible formatted aggregate, exact empty state, no merch ratings and retain purchase controls', async t => {
  const h = await mount(t, '/pizzas');
  await h.flush(() => h.request('/api/products?category=pizza').resolve([pizza, unrated]));
  const cards = [...h.host.querySelectorAll('main .card')];
  const rated = cards.find(node => node.textContent.includes('Test pizza'));
  const empty = cards.find(node => node.textContent.includes('Unrated pizza'));
  assert.equal(rated.querySelector('[role=img]').getAttribute('aria-label'), '4.0 out of 5 stars, 21 ratings');
  assert.equal(rated.querySelector('[role=img] [aria-hidden=true]').textContent, '4.0 ★ (21)');
  assert.match(rated.textContent, /Vegetarian/);
  assert.match(rated.textContent, /Pizza of the Day/);
  assert.match(rated.textContent, /\$15\.00/);
  assert.ok([...rated.querySelectorAll('a')].every(a => a.getAttribute('href') === '/product/1'));
  assert.equal(empty.querySelector('p').textContent, 'No ratings yet');
  await h.click([...rated.querySelectorAll('button')].find(node => node.textContent === 'Add'));
  assert.equal(JSON.parse(localStorage.getItem('planet-pizza-cart'))[0].product.id, 1);
  await h.go('/merch');
  await h.flush(() => h.request('/api/products?category=merch').resolve([merch]));
  assert.equal(h.host.querySelector('main [role=img]'), null);
  assert.doesNotMatch(h.host.querySelector('main').textContent, /No ratings yet|ratings/);
});

test('submission sends normalized exact body, inserts once, trims 20 and uses server aggregate without remount; SPA menu refetches', async t => {
  const h = await mount(t);
  await loadDetail(h);
  await h.flush(() => h.request('/api/products/1/ratings').resolve({
    ratings: Array.from({ length: 20 }, (_, i) => rating(30 - i)), ...summary,
  }));
  assert.equal(reviewList(h).length, 20);
  assert.match(reviewList(h)[0].textContent, /Reviewer 30/);
  assert.ok(reviewList(h)[0].querySelector('time').textContent);
  await h.click(h.host.querySelector('[name=stars][value="5"]'));
  await h.input('#rating-name', '  <Ada>  ');
  await h.input('#rating-comment', '  <script>great!</script>  ');
  await h.submit();
  const post = h.request('/api/products/1/ratings', 'POST');
  assert.deepEqual(JSON.parse(post.init.body), { stars: 5, display_name: '<Ada>', comment: '<script>great!</script>' });
  assert.equal(h.button('Submitting…').disabled, true);
  await h.submit();
  assert.equal(h.requests.filter(r => r.init.method === 'POST').length, 1, 'pending submit is not repeated');
  await h.flush(() => post.resolve({
    rating: rating(40, { stars: 5, display_name: '<Ada>', comment: '<script>great!</script>' }),
    rating_average: 4.7, rating_count: 52,
  }, 201));
  assert.match(h.host.querySelector('[aria-labelledby="ratings-heading"]').textContent, /4\.7 ★ \(52\)/);
  assert.equal(reviewList(h).length, 20);
  assert.match(reviewList(h)[0].textContent, /<Ada>.*<script>great!<\/script>/);
  assert.equal(h.host.querySelector('script'), null, 'user text is not HTML');
  assert.doesNotMatch(reviewList(h).at(-1).textContent, /Reviewer 11/);
  assert.equal(h.host.querySelectorAll('[name=stars]:checked').length, 0);
  assert.equal(h.host.querySelector('#rating-name').value, '');
  assert.equal(h.host.querySelector('#rating-comment').value, '');
  assert.match(h.host.querySelector('form [role=status]').textContent, /Your rating was added/);
  assert.equal(h.requests.filter(r => r.url === '/api/products/1').length, 1, 'detail was not reloaded');
  await h.go('/pizzas');
  await h.flush(() => h.request('/api/products?category=pizza').resolve([{ ...pizza, rating_average: 4.7, rating_count: 52 }]));
  assert.ok(h.host.querySelector('[aria-label="4.7 out of 5 stars, 52 ratings"]'));
});

test('required and trimmed-length validation is inline; server field/form errors and network failures preserve inputs and totals', async t => {
  const h = await mount(t);
  await loadDetail(h);
  await h.flush(() => h.request('/api/products/1/ratings').resolve({ ratings: [], ...summary }));
  await h.submit();
  const radio = h.host.querySelector('[name=stars]');
  assert.equal(radio.getAttribute('aria-invalid'), 'true');
  assert.match(h.host.querySelector(`#${radio.getAttribute('aria-describedby')}`).textContent, /Choose/);
  assert.equal(h.requests.filter(r => r.init.method === 'POST').length, 0);
  await h.click(h.host.querySelector('[value="3"]'));
  await h.input('#rating-name', 'x'.repeat(41));
  await h.input('#rating-comment', 'x'.repeat(281));
  await h.submit();
  assert.match(h.host.querySelector('#name-error').textContent, /40/);
  assert.match(h.host.querySelector('#comment-error').textContent, /280/);
  await h.input('#rating-name', ' '.repeat(5) + 'x'.repeat(40) + ' ');
  await h.input('#rating-comment', 'saved input');
  await h.submit();
  await h.flush(() => h.request('/api/products/1/ratings', 'POST').resolve({
    error: 'Invalid rating', details: { formErrors: ['Please check this submission'], fieldErrors: { comment: ['Server comment error'] } },
  }, 400));
  assert.equal(h.host.querySelector('#rating-comment').getAttribute('aria-invalid'), 'true');
  assert.match(h.host.querySelector('#comment-error').textContent, /Server comment error/);
  assert.match(h.host.querySelector('form [role=alert]').textContent, /Please check this submission/);
  assert.equal(h.host.querySelector('#rating-comment').value, 'saved input');
  assert.equal(h.host.querySelector('[name=stars]:checked').value, '3');
  assert.ok(h.host.querySelector('[aria-label="4.0 out of 5 stars, 21 ratings"]'));
  assert.equal(reviewList(h).length, 0);
  await h.submit();
  await h.flush(() => h.request('/api/products/1/ratings', 'POST').reject(new TypeError('Network unavailable')));
  assert.match(h.host.querySelector('form [role=alert]').textContent, /Could not confirm.*check recent ratings/);
  assert.equal(h.host.querySelector('#rating-comment').value, 'saved input');
  assert.equal(reviewList(h).length, 0);
  assert.equal(h.button('Submit rating').disabled, false);
});

test('ratings GET is recoverable independently; late GET cannot overwrite POST and navigation ignores old detail and POST responses', async t => {
  const h = await mount(t);
  await loadDetail(h);
  await h.flush(() => h.request('/api/products/1/ratings').resolve({ error: 'Ratings request failed' }, 500));
  assert.ok(h.button('Add to cart'));
  assert.match(h.host.querySelector('[aria-labelledby=ratings-heading] [role=alert]').textContent, /Could not load recent ratings/);
  await h.click(h.button('Retry ratings'));
  const staleGet = h.request('/api/products/1/ratings');
  await h.click(h.host.querySelector('[value="5"]'));
  await h.submit();
  await h.flush(() => h.request('/api/products/1/ratings', 'POST').resolve({
    rating: rating(99), rating_average: 4.8, rating_count: 77,
  }, 201));
  assert.equal(staleGet.init.signal.aborted, true);
  await h.flush(() => staleGet.resolve({ ratings: [], rating_average: null, rating_count: 0 }));
  assert.ok(h.host.querySelector('[aria-label="4.8 out of 5 stars, 77 ratings"]'));
  assert.match(reviewList(h)[0].textContent, /Reviewer 99/);
  await h.click(h.host.querySelector('[value="2"]'));
  await h.submit();
  const stalePost = h.request('/api/products/1/ratings', 'POST');
  await h.go('/product/2');
  const staleProduct = h.request('/api/products/2');
  await h.go('/product/3');
  await loadDetail(h, merch);
  await h.flush(() => {
    staleProduct.resolve(unrated);
    stalePost.resolve({ rating: rating(100), rating_average: 1, rating_count: 999 }, 201);
  });
  assert.equal(staleProduct.init.signal.aborted, true);
  assert.equal(stalePost.init.signal.aborted, true);
  assert.equal(h.host.querySelector('main h1').textContent, 'Test patch');
  assert.equal(h.host.querySelector('form'), null);
  assert.equal(h.request('/api/products/3/ratings'), undefined);
  assert.equal(h.request('/api/products/2/ratings'), undefined);
  await h.go('/product/1');
  await loadDetail(h);
  assert.equal(h.host.querySelectorAll('[name=stars]:checked').length, 0);
  assert.equal(h.host.querySelector('form [role=status]').textContent, '');
});
