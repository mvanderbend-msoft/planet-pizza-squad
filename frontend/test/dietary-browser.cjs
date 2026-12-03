async (page) => {
  // Supplemental native checks: jsdom cannot prove default keyboard actions or layout.
  // Invoke this function with an existing native Playwright page against npm run smoke:serve.
  const base = 'http://127.0.0.1:4177';
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const fixture = (id, name, dietary_tags) => ({
    id, sku: `BROWSER-TEST-${id}`, name, dietary_tags, category: 'pizza',
    description: 'Synthetic browser fixture only', price_cents: 1299,
    image_url: '/images/placeholder.svg', stock: 20,
    rating_average: null, rating_count: 0,
  });
  const products = [
    fixture(101, 'Browser plain', []),
    fixture(102, 'Browser vegetarian', ['vegetarian']),
    fixture(103, 'Browser hot dairy', ['vegetarian', 'spicy']),
    fixture(104, 'Browser vegan', ['vegetarian', 'vegan']),
    fixture(105, 'Browser hot vegan', ['vegetarian', 'vegan', 'spicy']),
  ];
  const errors = [];
  const onError = error => errors.push(error.message);
  page.on('pageerror', onError);
  const context = page.context();
  await context.clearCookies();
  await page.unrouteAll();
  const calls = [];
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/products') {
      calls.push(url);
      const tags = url.searchParams.get('tags')?.split(',') ?? [];
      return route.fulfill({ json: products.filter(p => tags.every(tag => p.dietary_tags.includes(tag))) });
    }
    if (url.pathname === '/api/pizza-of-the-day') {
      return route.fulfill({ json: {
        product: products[4], original_price_cents: 1299, discounted_price_cents: 1039,
        valid_date: new Date().toISOString().slice(0, 10),
      } });
    }
    return route.fulfill({ status: 404, json: { error: 'Order not found' } });
  });
  const chip = name => page.getByRole('button', { name, exact: true });
  const card = name => page.locator('main .card').filter({
    has: page.getByRole('link', { name, exact: true }),
  });
  const pressed = async (name, value) => {
    await page.waitForFunction(({ name, value }) =>
      [...document.querySelectorAll('fieldset button')].some(b =>
        b.textContent === name && b.getAttribute('aria-pressed') === String(value)), { name, value });
  };
  const visibleCards = async names => {
    await page.waitForFunction(names =>
      JSON.stringify([...document.querySelectorAll('main .card img')].map(img => img.alt)) === JSON.stringify(names), names);
  };
  try {
    await page.goto(`${base}/pizzas`);
    await page.evaluate(() => localStorage.clear());
    await page.goto(`${base}/pizzas?campaign=earth&tags=spicy%2Cvegetarian%2Cspicy`);
    await pressed('Vegetarian', true);
    await pressed('Spicy', true);
    await visibleCards(['Browser hot dairy', 'Browser hot vegan']);
    check(calls.at(-1).searchParams.get('category') === 'pizza', 'native category transport');
    check(calls.at(-1).searchParams.get('tags') === 'vegetarian,spicy', 'canonical deep link transport');
    await page.reload();
    await visibleCards(['Browser hot dairy', 'Browser hot vegan']);
    await pressed('Vegetarian', true);
    await pressed('Spicy', true);

    await page.locator('body').click({ position: { x: 1, y: 1 } });
    let found = false;
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      if (await chip('Vegetarian').evaluate(button => button === document.activeElement)) {
        found = true;
        break;
      }
    }
    check(found, 'Vegetarian must be reachable by native Tab');
    const focusStyle = await chip('Vegetarian').evaluate(button => {
      const style = getComputedStyle(button);
      return { visible: button.matches(':focus-visible'), outline: style.outlineStyle, width: style.outlineWidth };
    });
    check(focusStyle.visible && focusStyle.outline !== 'none' && parseFloat(focusStyle.width) >= 2,
      'keyboard chip focus has a visible computed outline');
    await page.keyboard.press('Tab');
    check(await chip('Vegan').evaluate(button => button === document.activeElement), 'native chip Tab order');
    let history = await page.evaluate(() => window.history.length);
    await page.keyboard.press('Space');
    await pressed('Vegan', true);
    await visibleCards(['Browser hot vegan']);
    check(await page.evaluate(() => window.history.length) === history + 1, 'Space pushes exactly one history entry');
    check(await chip('Vegan').evaluate(button => button === document.activeElement), 'Space retains chip focus');
    check(new URL(page.url()).searchParams.get('tags') === 'vegetarian,vegan,spicy', 'native canonical toggle URL');
    await page.keyboard.press('Tab');
    check(await chip('Spicy').evaluate(button => button === document.activeElement), 'Spicy follows Vegan');
    history = await page.evaluate(() => window.history.length);
    await page.keyboard.press('Enter');
    await pressed('Spicy', false);
    await visibleCards(['Browser vegan', 'Browser hot vegan']);
    check(await page.evaluate(() => window.history.length) === history + 1, 'Enter pushes exactly one history entry');
    check(await chip('Spicy').evaluate(button => button === document.activeElement), 'Enter retains chip focus');
    await page.goBack();
    await pressed('Spicy', true);
    await visibleCards(['Browser hot vegan']);
    await page.goForward();
    await pressed('Spicy', false);
    await visibleCards(['Browser vegan', 'Browser hot vegan']);
    await page.reload();
    await visibleCards(['Browser vegan', 'Browser hot vegan']);

    await page.goto(`${base}/pizzas?tags=vegetarian,vegan,spicy&campaign=earth`);
    await visibleCards(['Browser hot vegan']);
    const layouts = [];
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const geometry = await page.evaluate(() => {
        const box = element => {
          const r = element.getBoundingClientRect();
          return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
        };
        const card = document.querySelector('main .card');
        return {
          viewport: innerWidth, scroll: document.documentElement.scrollWidth,
          chips: [...document.querySelectorAll('fieldset button')].map(box),
          badges: [...card.querySelectorAll('[data-dietary-badges] span[aria-hidden]')].map(icon => ({
            ...box(icon.parentElement), text: icon.parentElement.textContent,
            hidden: icon.getAttribute('aria-hidden'), visibility: getComputedStyle(icon).visibility,
          })),
          promotion: box([...card.querySelectorAll('span')].find(span => span.textContent === 'Pizza of the Day')),
          add: box(card.querySelector('button')),
        };
      });
      check(geometry.scroll <= geometry.viewport, `${width}: no horizontal overflow`);
      const boxes = [...geometry.chips, ...geometry.badges, geometry.promotion, geometry.add];
      for (const box of boxes) {
        check(box.left >= 0 && box.right <= width && box.width > 0 && box.height > 0,
          `${width}: badges/chips/Add stay visible within viewport`);
      }
      const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) check(!overlaps(boxes[i], boxes[j]), `${width}: no control/badge overlap`);
      }
      check(geometry.badges.length === 3 && ['Vegetarian', 'Vegan', 'Spicy'].every(label =>
        geometry.badges.some(badge => badge.text.includes(label) && badge.hidden === 'true' && badge.visibility === 'visible')),
      `${width}: three visible icon/text badges with decorative icons hidden from AT`);
      layouts.push({ width, chipRows: new Set(geometry.chips.map(box => box.top)).size, badges: geometry.badges.length });
    }
    check(layouts[0].chipRows > 1, 'mobile chips/Clear wrap rather than overflow');

    await chip('Spicy').focus();
    await page.keyboard.press('Tab');
    check(await chip('Clear filters').evaluate(button => button === document.activeElement), 'Clear follows chips in native Tab order');
    history = await page.evaluate(() => window.history.length);
    await page.keyboard.press('Enter');
    await visibleCards(products.map(p => p.name));
    check(await page.evaluate(() => window.history.length) === history + 1, 'Clear Enter pushes one entry');
    check(new URL(page.url()).searchParams.toString() === 'campaign=earth', 'native Clear removes only dietary keys');
    await chip('Vegetarian').focus();
    await page.keyboard.press('Space');
    await pressed('Vegetarian', true);
    await chip('Spicy').focus();
    await page.keyboard.press('Tab');
    history = await page.evaluate(() => window.history.length);
    await page.keyboard.press('Space');
    await visibleCards(products.map(p => p.name));
    check(await page.evaluate(() => window.history.length) === history + 1, 'Clear Space pushes one entry');

    const beforeInvalid = calls.length;
    await page.goto(`${base}/pizzas?campaign=earth&tags=vegetarian,unknown&tags[]=vegan`);
    await page.getByRole('alert').filter({ hasText: 'Invalid dietary filters' }).waitFor();
    check(calls.length === beforeInvalid, 'invalid native deep link sends no catalog fetch');
    check(await chip('Vegan').isDisabled(), 'invalid native deep link disables chips');
    await chip('Clear filters').focus();
    await page.keyboard.press('Enter');
    await visibleCards(products.map(p => p.name));
    check(new URL(page.url()).searchParams.toString() === 'campaign=earth', 'native invalid Clear preserves unrelated key');
    await card('Browser hot vegan').getByRole('button', { name: 'Add', exact: true }).click();
    await page.locator('header').getByRole('link', { name: /^Cart/ }).click();
    await page.getByRole('heading', { name: 'Cargo Bay' }).waitFor();
    check((await page.locator('main').innerText()).includes('$10.39'), 'native Add still uses daily promotion in cart');

    await page.goto(`${base}/orders/track`);
    await page.getByRole('textbox', { name: 'Order number', exact: true }).fill('00015');
    await page.keyboard.press('Enter');
    await page.waitForURL('**/orders/15/track');
    check(errors.length === 0, `native page errors: ${errors.join('; ')}`);
    return { passed: true, keyboard: 'Tab, focus-visible, Space/Enter chips and Clear; native lookup Enter',
      history: 'deep link, reload, Back/Forward, canonical transport and unrelated keys', layouts };
  } finally {
    if (page.url().startsWith(base)) await page.evaluate(() => localStorage.clear());
    await page.goto('about:blank');
    await page.unrouteAll();
    page.off('pageerror', onError);
  }
}
