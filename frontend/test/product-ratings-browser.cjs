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
    id: 1, product_id: 101, stars: 4, display_name: 'N'.repeat(40), comment: 'C'.repeat(280),
    created_at: '2026-12-01T10:00:00.000Z',
  }];
  const submissions = [];
  const errors = [];
  let documentLoads = 0;
  const onRequest = request => { if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documentLoads++; };
  const onError = error => errors.push(error.message);
  page.on('pageerror', onError);
  page.on('request', onRequest);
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
          ...body, id: ratings.length + 1, product_id: 101, created_at: '2026-12-03T17:00:00.000Z',
          display_name: body.display_name || 'Anonymous', comment: body.comment || null,
        };
        ratings = [rating, ...ratings];
        pizza.rating_count = ratings.length;
        pizza.rating_average = Math.round(ratings.reduce((sum, item) => sum + item.stars, 0) / ratings.length * 10) / 10;
        return route.fulfill({ status: 201, json: {
          rating, rating_average: pizza.rating_average, rating_count: pizza.rating_count,
        } });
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
    const initialDocumentLoads = documentLoads;
    await page.getByRole('button', { name: 'Submit rating', exact: true }).click();
    const invalid = page.getByRole('radio', { name: '1 star', exact: true });
    check(await invalid.getAttribute('aria-invalid') === 'true', 'missing stars marked invalid');
    const description = await invalid.getAttribute('aria-describedby');
    check(description && await page.locator(`#${description}`).textContent().then(text => text.includes('Choose 1 to 5')),
      'required-radio error is programmatically associated');
    check(submissions.length === 0, 'invalid form does not submit');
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
    for (let value = 2; value <= 5; value++) {
      await page.keyboard.press('ArrowRight');
      check(await page.getByRole('radio', { name: `${value} stars`, exact: true }).isChecked(), `native arrows select ${value}`);
    }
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
    await last.check();
    await page.locator('#rating-name').fill('Default Enter');
    await page.locator('#rating-name').press('Enter');
    await page.getByRole('img', { name: '4.7 out of 5 stars, 3 ratings', exact: true }).waitFor();
    check(submissions.length === 2 && submissions[1].stars === 5 && submissions[1].display_name === 'Default Enter' &&
      submissions[1].comment === '', 'native Enter in optional input invokes default form submit');
    check(documentLoads === initialDocumentLoads && new URL(page.url()).pathname === '/product/101',
      'valid and invalid form submission cause no document navigation or reload');
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const geometry = await page.evaluate(() => ({
        viewport: window.innerWidth, scroll: document.documentElement.scrollWidth,
        fields: [...document.querySelectorAll('form input, form textarea, form button, main section[aria-labelledby=ratings-heading] [role=img], ul[aria-label="Recent ratings"] > li')].map(node => {
          const box = node.getBoundingClientRect();
          return { left: box.left, right: box.right, width: box.width };
        }),
      }));
      check(geometry.scroll <= geometry.viewport, `no horizontal page overflow at ${width}`);
      check(geometry.fields.every(box => box.width > 0 && box.left >= 0 && box.right <= width),
        `summary, long review and form controls fit viewport at ${width}`);
    }
    await page.reload();
    await page.getByRole('img', { name: '4.7 out of 5 stars, 3 ratings', exact: true }).waitFor();
    await page.getByRole('list', { name: 'Recent ratings' }).getByText('Native Ada', { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Pizzas', exact: true }).click();
    await page.getByRole('button', { name: 'Add', exact: true }).waitFor();
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const card = page.locator('main .card').filter({ has: page.getByRole('link', { name: 'Browser pizza', exact: true }) });
      check(await card.locator('[data-dietary-badges] > span').filter({ hasText: 'Vegetarian' }).count() === 1, 'dietary badge preserved');
      check(await card.getByText('Pizza of the Day', { exact: true }).count() === 1, 'daily badge preserved');
      check(await card.getByText('$15.00', { exact: true }).count() === 1, 'base price preserved');
      check(await card.getByRole('img', { name: '4.7 out of 5 stars, 3 ratings', exact: true }).count() === 1,
        'menu refetch shows persisted summary');
      const boxes = await card.locator('[role=img], button, [data-dietary-badges] > span, span.self-start, a').evaluateAll(nodes => nodes.map(node => {
        const { left, right, top, bottom } = node.getBoundingClientRect();
        return { left, right, top, bottom };
      }));
      check(boxes.every(box => box.right > box.left && box.left >= 0 && box.right <= width),
        `card summary, badges, links and Add fit viewport at ${width}`);
      const add = await card.getByRole('button', { name: 'Add', exact: true }).boundingBox();
      const aggregate = await card.getByRole('img', { name: '4.7 out of 5 stars, 3 ratings', exact: true }).boundingBox();
      check(add && aggregate && add.y >= aggregate.y + aggregate.height, `Add does not overlap summary at ${width}`);
    }
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    check(await page.evaluate(() => JSON.parse(localStorage.getItem('planet-pizza-cart'))[0].product.id) === 101,
      'Add remains functional next to summary and badges');
    check(errors.length === 0, `no browser exceptions: ${errors.join(', ')}`);
    return { passed: true, submissions, widths: [390, 1280], checks: [
      'native Tab/Space/arrows and visible focus', 'native Enter submit', 'immediate review/server aggregate',
      'inline error association', 'native default Enter in text input', 'no document navigation/reload',
      'form reset', '390/1280px summary, long review, form, badges and Add geometry',
      'hard reload/menu refetch read persisted fixture', 'card Add works',
    ] };
  } finally {
    await page.unrouteAll({ behavior: 'wait' });
    page.off('pageerror', onError);
    page.off('request', onRequest);
  }
};
