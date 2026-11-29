import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

test('desktop homepage opens with a full-width PDF drop zone before the introduction and studio links', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  const headline = page.getByRole('heading', { level: 1 });
  await expect(headline).toHaveText('One PDF, ready to send.');
  const drop = page.getByRole('region', { name: 'Drop PDFs or images here' });
  const introduction = page.getByRole('region', { name: 'One PDF, ready to send.' });
  const chooser = drop.getByRole('button', { name: 'Choose files', exact: true });
  await expect(chooser).toBeEnabled();
  await expect(chooser).toBeInViewport();
  await expect(page.locator('.workspace-content > section').first()).toHaveAttribute('aria-labelledby', 'drop-title');
  await expect(introduction.getByText('Combine PDFs and photos, arrange pages, then compress your PDF or set a password before sharing.')).toBeVisible();
  const content = await page.locator('.workspace-content').boundingBox();
  const importPanel = await drop.boundingBox();
  const copy = await introduction.boundingBox();
  const related = await page.getByRole('complementary', { name: 'More from Quack & Honk' }).boundingBox();
  expect(importPanel!.x).toBeCloseTo(content!.x, 1);
  expect(importPanel!.width).toBeCloseTo(content!.width, 1);
  expect(copy!.y).toBeGreaterThanOrEqual(importPanel!.y + importPanel!.height);
  expect(related!.y).toBeGreaterThanOrEqual(copy!.y + copy!.height);

  // Keyboard activation proves the prominent control opens the real input.
  await chooser.focus();
  const pendingChooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  const fileChooser = await pendingChooser;
  const pdf = await PDFDocument.create();
  pdf.addPage([240, 360]);
  await fileChooser.setFiles({ name: 'welcome.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your document');
  await expect(page.getByRole('complementary', { name: 'More from Quack & Honk' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Download all pages (${await page.locator('article').count()})`, exact: true })).toBeEnabled();
});

for (const width of [320, 390, 768]) {
  test(`homepage at ${width}px keeps import and formats visible without overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('One PDF, ready to send.');
    const chooser = page.getByRole('button', { name: 'Choose files', exact: true });
    await expect(chooser).toBeEnabled();
    await expect(chooser).toBeInViewport();
    const hero = page.getByRole('img', { name: 'Quack and Honk arranging PDF pages together' });
    await expect(hero).toHaveAttribute('width', '640');
    await expect(hero).toHaveAttribute('height', '320');
    const source = await hero.evaluate(async (image: HTMLImageElement) => {
      await image.decode();
      return new URL(image.currentSrc).pathname;
    });
    expect(source).toMatch(new RegExp(`^/assets/quack-honk-pdf-hero-${width <= 440 ? 160 : 256}-.+\\.webp$`));
    const formats = page.getByText('PDF · JPG / JPEG · PNG · WebP', { exact: true });
    await expect(formats).toBeInViewport();
    const formatsBox = (await formats.boundingBox())!;
    const headlineBox = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
    expect(headlineBox.y).toBeGreaterThan(formatsBox.y + formatsBox.height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await chooser.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await expect(page.getByRole('banner').getByRole('link')).toHaveCount(0);
    const related = page.getByRole('complementary', { name: 'More from Quack & Honk' });
    const sibling = related.getByRole('link', { name: 'QH Image (opens in a new tab)' });
    await expect(related.getByRole('link')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'QH Image (opens in a new tab)' })).toHaveCount(1);
    await sibling.scrollIntoViewIfNeeded();
    await expect(sibling).toBeInViewport();
    expect((await sibling.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('compact header switches language with the keyboard and keeps Thai import visible', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/');
  const thai = page.getByRole('button', { name: 'ไทย', exact: true });
  const english = page.getByRole('button', { name: 'EN', exact: true });
  for (const button of [thai, english]) {
    const bounds = (await button.boundingBox())!;
    expect(bounds.width).toBeGreaterThanOrEqual(44);
    expect(bounds.height).toBeGreaterThanOrEqual(44);
  }
  await expect(english).toHaveAttribute('aria-pressed', 'true');
  await thai.focus();
  await page.keyboard.press('Enter');
  await expect(thai).toHaveAttribute('aria-pressed', 'true');
  await expect(english).toHaveAttribute('aria-pressed', 'false');
  await expect(page).toHaveTitle('Quack & Honk PDF · รวมไฟล์ จัดหน้า และบีบอัด PDF');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('รวมเป็น PDF เดียว พร้อมส่งต่อ');
  await expect(page.getByRole('button', { name: 'เลือกไฟล์', exact: true })).toBeInViewport();
  await expect(page.getByText('PDF · JPG / JPEG · PNG · WebP', { exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'ฟอร์แมตและความเป็นส่วนตัว' }).click();
  const dialog = page.getByRole('dialog', { name: 'ฟอร์แมตและความเป็นส่วนตัว' });
  await expect(dialog.getByText(/นำเข้า PDF, JPG\/JPEG, PNG และ WebP/)).toBeVisible();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'ปิด' }).click();
  await page.reload();
  await expect(thai).toHaveAttribute('aria-pressed', 'true');
  await english.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('One PDF, ready to send.');
});

test('editorial fonts decode from same-origin bundled assets', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', request => { if (request.url().includes('.woff2')) requests.push(request.url()); });
  await page.goto('/');
  const fonts = await page.evaluate(async () => {
    const display = await document.fonts.load('40px "DM Serif Display"');
    const body = await document.fonts.load('16px "DM Sans"');
    const wordmark = await document.fonts.load('600 25px Fraunces');
    const product = await document.fonts.load('500 13px Figtree');
    return [display, body, wordmark, product].every(faces =>
      faces.length > 0 && faces.every(face => face.status === 'loaded'));
  });
  expect(fonts).toBe(true);
  expect(requests.length).toBeGreaterThanOrEqual(4);
  for (const request of requests) {
    const url = new URL(request);
    expect(url.origin).toBe(new URL(baseURL!).origin);
    expect(url.pathname).toMatch(/^\/assets\/.*\.woff2$/);
    expect(url.search).toBe('');
  }
});

test('warm workspace keeps long filenames and page actions usable on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/');
  const pdf = await PDFDocument.create();
  pdf.addPage([240, 360]);
  pdf.addPage([300, 360]);
  const name = `${'a-long-document-name-'.repeat(8)}.pdf`;
  await page.locator('input[type=file]').setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('article')).toHaveCount(2);
  const card = page.locator('article').first();
  await card.scrollIntoViewIfNeeded();
  await expect(card.getByRole('button', { name: `Preview page 1 from ${name}`, exact: true })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Move page 1 right', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Move page 1 right', exact: true }).click();
  await expect(page.getByRole('button', { name: `Download all pages (${await page.locator('article').count()})`, exact: true })).toBeEnabled();
});

test('page actions stay visible and follow reading order when tabbing on a short screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 360 });
  await page.goto('/');
  const pdf = await PDFDocument.create();
  for (let index = 0; index < 3; index++) pdf.addPage([240, 360]);
  await page.locator('input[type=file]').setInputFiles({
    name: 'short-screen.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
  });
  const card = page.getByRole('article', { name: 'Page 2 from short-screen.pdf' });
  const thumbnail = card.getByRole('button', { name: 'Select page 2 from short-screen.pdf' });
  await thumbnail.focus();
  const actions = [
    card.getByRole('button', { name: 'Preview page 2 from short-screen.pdf' }),
    card.getByRole('button', { name: 'Move page 2 left' }),
    card.getByRole('button', { name: 'Move page 2 right' }),
  ];
  for (const action of actions) {
    await page.keyboard.press('Tab');
    await expect(action).toBeFocused();
    await expect(action).toBeInViewport();
    expect(await action.evaluate(element => {
      const { left, top, width, height } = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    })).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  await expect(actions[1]).toBeFocused();
  expect((await actions[0].boundingBox())!.y).toBeLessThan((await actions[1].boundingBox())!.y);
});

test('homepage remains readable and usable with 200 percent content zoom', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  const chooser = page.getByRole('button', { name: 'Choose files', exact: true });
  await expect(chooser).toBeEnabled();
  await chooser.scrollIntoViewIfNeeded();
  await expect(chooser).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('mobile save and recovery controls have full touch targets', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const pdf = await PDFDocument.create();
  pdf.addPage([240, 360]);
  await page.locator('input[type=file]').setInputFiles({ name: 'touch-targets.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await expect(page.locator('article')).toHaveCount(1);
  const shortcuts = page.locator('.shortcut-help > summary');
  expect((await shortcuts.boundingBox())!.height).toBeGreaterThanOrEqual(42);
  await shortcuts.click();
  await expect(page.locator('.shortcut-help dl')).toBeVisible();
  await shortcuts.click();
  await expect(page.locator('.shortcut-help dl')).toBeHidden();
  const protect = page.getByRole('checkbox', { name: 'Set a password to open the PDF', exact: true });
  const recovery = page.getByRole('checkbox', { name: 'Remember work on this device', exact: true });
  for (const checkbox of [protect, recovery]) {
    expect(await checkbox.evaluate(node => node.closest('label')!.getBoundingClientRect().height)).toBeGreaterThanOrEqual(42);
  }
  await recovery.check();
  await expect(page.getByTestId('recovery-status')).toHaveText('Saved on this device');
  const clear = page.getByRole('button', { name: 'Clear saved work', exact: true });
  expect((await clear.boundingBox())!.height).toBeGreaterThanOrEqual(42);
  await clear.click();
  await expect(page.getByTestId('recovery-status')).toHaveText('Saved copy cleared. Recovery is off.');
  await expect(page.locator('article')).toHaveCount(1);
});

test('recovery guidance stays visible while its details can be opened with the keyboard', async ({ page }) => {
  await page.goto('/');
  const recovery = page.getByRole('checkbox', { name: 'Remember work on this device', exact: true });
  const guidance = page.getByText('If enabled, source files and page edits stay in this browser until cleared. Anyone using this browser can restore unprotected files.', { exact: true });
  const details = page.locator('.recovery-details');
  const summary = details.locator('summary');
  await expect(guidance).toBeVisible();
  await expect(recovery).not.toBeChecked();
  await expect(page.getByTestId('recovery-status')).toBeVisible();
  await expect(details.locator('p')).toBeHidden();
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(details.locator('p')).toBeVisible();
  await expect(details.locator('p')).toContainText('passwords and unlocked copies are never saved');
  await expect(recovery).not.toBeChecked();
  await page.keyboard.press('Enter');
  await expect(details.locator('p')).toBeHidden();
  await expect(guidance).toBeVisible();
  await expect(page.getByTestId('recovery-status')).toBeVisible();
  await page.getByRole('button', { name: 'ไทย', exact: true }).click();
  await expect(summary).toHaveText('รายละเอียดการจดจำงาน');
  await expect(guidance).toHaveCount(0);
  await expect(page.locator('#recovery-guidance')).toHaveText('เมื่อเปิดใช้ จะเก็บไฟล์ต้นฉบับและการแก้ไขหน้าไว้ในเบราว์เซอร์จนกว่าจะล้าง ผู้ใช้เบราว์เซอร์นี้กู้คืนไฟล์ที่ไม่ได้ป้องกันได้');
});
