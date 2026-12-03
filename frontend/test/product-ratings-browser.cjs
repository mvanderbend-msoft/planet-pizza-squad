async (page) => {
  // Run with an isolated Playwright context and the built frontend preview on 4178.
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  const pizza = {
    id: 101, sku: 'RATING-BROWSER', name: 'Browser pizza', category: 'pizza',
    description: 'Synthetic browser fixture', price_cents: 1500, stock: 10,
    image_url: '/images/placeholder.svg', dietary_tags: ['vegetarian'],
    rating_average: 4, rating_count: 1,
  }
  let ratings = [{
    id: 1, product_id: 101, stars: 4, display_name: 'Sample', comment: 'Nice',
    created_at: '2026-12-01T10:00:00.000Z',
  }];
  const submissions = [];
  const errors = [];
  const onError = error => errors.push(error.message);
  page.on('pageerror', onError);
  await page.route('**/api/**', route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === '/api/pizza-of-the-day') return route.fulfill({ json: {
      product: pizza, original_price_cents: 1500, discounted_price_cents: 1200,
      valid_date: new Date().toISOString().slice(0, 10),
    } });
    if (url.pathname === '/api/products/101/ratings') {
      if (request.method() === 'POST') {
        const body = request.postDataJSON();
        submissions.push(body);
        const rating = {
          ...body, id: 2, product_id: 101, created_at: '2026-12-03T17:00:00.000Z',
          display_name: body.display_name || 'Anonymous', comment: body.comment || null,
        };
        ratings = [rating, ...ratings];
        pizza.rating_average = 4.5;
        pizza.rating_count = 2;
        return route.fulfill({ status: 201, json: { rating, rating_average: 4.5, rating_count: 2 } });
      }
      return route.fulfill({ json: { ratings, rating_average: pizza.rating_average, rating_count: pizza.rating_count } });
    }
    if (url.pathname === '/api/products/101') return route.fulfill({ json: pizza });
    if (url.pathname === '/api/products') return route.fulfill({ json: [pizza] });
    return route.fulfill({ status: 404, json: { error: 'Product not found' } });
  });
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('http://127.0.0.1:4178/product/101');
    await page.getByRole('heading', { name: 'Rate this pizza', exact: true }).waitFor();
    await page.getByRole('list', { name: 'Recent ratings' }).waitFor();
    await page.locator('body').click({ position: { x: 1, y: 1 } });
    const first = page.getByRole('radio', { name: '1 star', exact: true });
    let reachable = false;
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      if (await first.evaluate(node => node === document.activeElement)) { reachable = true; break; }
    }
    check(reachable, 'native Tab reaches required radio group');
    await page.keyboard.press('Space');
    check(await first.isChecked(), 'native Space selects first radio');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
    const last = page.getByRole('radio', { name: '5 stars', exact: true });
    check(await last.isChecked(), 'native arrow keys select five stars');
    const focus = await last.evaluate(node => {
      const style = getComputedStyle(node);
      return { visible: node.matches(':focus-visible'), outline: style.outlineStyle, width: style.outlineWidth };
    });
    check(focus.visible && focus.outline !== 'none' && parseFloat(focus.width) >= 2, 'radio keyboard focus is visibly outlined');
    await page.keyboard.press('Tab');
    check(await page.locator('#rating-name').evaluate(node => node === document.activeElement), 'radio group is one Tab stop');
    await page.keyboard.type('Native Ada');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Native keyboard review');
    await page.keyboard.press('Tab');
    check(await page.getByRole('button', { name: 'Submit rating', exact: true }).evaluate(node => node === document.activeElement),
      'Tab reaches submit after optional fields');
    await page.keyboard.press('Enter');
    await page.getByRole('status').filter({ hasText: 'Your rating was added' }).waitFor();
    check(submissions.length === 1 && submissions[0].stars === 5 && submissions[0].display_name === 'Native Ada' &&
      submissions[0].comment === 'Native keyboard review', 'native Enter submits one exact payload');
    check(await page.getByRole('img', { name: '4.5 out of 5 stars, 2 ratings', exact: true }).count() === 1,
      'server summary updates without reload');
    check(await page.getByRole('list', { name: 'Recent ratings' }).locator('li').first().textContent().then(text => text.includes('Native Ada')),
      'new review is first');
    check(await page.locator('input[name=stars]:checked').count() === 0, 'successful native submit resets selection');
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const geometry = await page.evaluate(() => ({
        viewport: window.innerWidth, scroll: document.documentElement.scrollWidth,
        fields: [...document.querySelectorAll('form input, form textarea, form button')].map(node => {
          const box = node.getBoundingClientRect();
          return { left: box.left, right: box.right, width: box.width };
        }),
      }));
      check(geometry.scroll <= geometry.viewport, `no horizontal page overflow at ${width}`);
      check(geometry.fields.every(box => box.width > 0 && box.left >= 0 && box.right <= width),
        `form controls fit viewport at ${width}`);
    }
    await page.reload();
    await page.getByRole('img', { name: '4.5 out of 5 stars, 2 ratings', exact: true }).waitFor();
    await page.getByRole('list', { name: 'Recent ratings' }).getByText('Native Ada', { exact: true }).waitFor();
    check(errors.length === 0, `no browser exceptions: ${errors.join(', ')}`);
    return { passed: true, submissions, widths: [390, 1280], checks: [
      'native Tab/Space/arrows and visible focus', 'native Enter submit', 'immediate review/server aggregate',
      'form reset', 'mobile/desktop overflow and field geometry', 'hard reload reads persisted fixture',
    ] };
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    page.off('pageerror', onError);
  }
};
