import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';

const renderTimeout = 15_000;

async function pdfFile(name: string, widths: number[], rotation = 0) {
  const pdf = await PDFDocument.create();
  for (const width of widths) {
    const p = pdf.addPage([width, 400]);
    p.setRotation(degrees(rotation));
    p.drawRectangle({ x: 10, y: 20, width: 40, height: 60 });
  }
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}
async function downloadPdf(page: Page, buttonName: string) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: buttonName, exact: true }).click();
  const download = await pending;
  expect(await download.failure()).toBeNull();
  const path = await download.path();
  if (!path) throw new Error('The download has no local file');
  return { download, pdf: await PDFDocument.load(await readFile(path)) };
}
async function exportPdf(page: Page) {
  return (await downloadPdf(page, `Download all pages (${await page.locator('article').count()})`)).pdf;
}
async function expectThumbnails(page: Page, count: number) {
  const cards = page.locator('article');
  await expect(cards).toHaveCount(count, { timeout: renderTimeout });
  // Thumbnails are viewport-gated. Inspect every requested page in view,
  // regardless of how many rows the responsive grid needs.
  for (let index = 0; index < count; index += 1) {
    const card = cards.nth(index);
    await card.scrollIntoViewIfNeeded();
    const image = card.locator('.page-thumbnail img');
    await expect(image).toBeVisible({ timeout: renderTimeout });
    await expect.poll(() => image.evaluate((node: HTMLImageElement) =>
      node.complete && node.naturalWidth > 0 && node.src.startsWith('blob:'),
    ), { timeout: renderTimeout }).toBe(true);
  }
}

test('all seven locally served mascot files decode and the empty state introduces Quack and Honk arranging PDFs', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Your documents stay on this device.', { exact: true })).toBeVisible();
  await expect(page.getByText('Private · Browser-based', { exact: true })).toHaveCount(0);
  await expect.poll(() => page.locator('.mascot').evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
  await expect(page.locator('.mascot')).toHaveAttribute('src', '/mascots/quack-honk-pdf-hero.webp');
  await expect(page.locator('.mascot')).toHaveAttribute('alt', 'Quack and Honk arranging PDF pages together');
  const names = ['honk-happy', 'honk-error', 'honk-worried-warning', 'quack-hello', 'quack-working', 'quack-empty-state', 'quack-honk-pdf-hero'];
  for (const name of names) {
    expect(await page.evaluate(async name => {
      const image = new Image();
      image.src = `/mascots/${name}.webp`;
      await image.decode();
      return image.naturalWidth;
    }, name)).toBeGreaterThan(0);
  }
});

test('header keeps focus on PDF, related cards link to the studio and QH Image, and footer explains privacy', async ({ page }) => {
  await page.goto('/');

  const header = page.getByRole('banner');
  await expect(header.getByText('Quack & Honk', { exact: true })).toBeVisible();
  await expect(header.getByText('PDF', { exact: true })).toBeVisible();
  await expect(header.locator('img')).toHaveAttribute('src', '/app-icon.svg');
  await expect(header.getByRole('link')).toHaveCount(0);
  const related = page.getByRole('complementary', { name: 'More from Quack & Honk' });
  const sibling = related.getByRole('link', { name: 'QH Image (opens in a new tab)', exact: true });
  await expect(sibling).toHaveAccessibleDescription('Compress images or convert PNG to WebP on your device.');
  await expect(sibling).toHaveAttribute('href', 'https://image.quackandhonk.com');
  await expect(sibling).toHaveAttribute('target', '_blank');
  await expect(sibling).toHaveAttribute('rel', 'noopener noreferrer');
  const studio = related.getByRole('link', { name: 'Meet Quack & Honk (opens in a new tab)' });
  await expect(studio).toHaveAttribute('href', 'https://quackandhonk.com');
  await expect(studio).toHaveAttribute('target', '_blank');
  await expect(studio).toHaveAttribute('rel', 'noopener noreferrer');

  const footer = page.getByRole('contentinfo');
  await expect(footer).toBeVisible();
  const link = footer.getByRole('link', { name: 'A Quack & Honk tool (opens in a new tab)', exact: true });
  await expect(link).toHaveText('A Quack & Honk tool');
  await expect(link).toHaveAttribute('href', 'https://quackandhonk.com');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(footer.locator('a[href="https://quackandhonk.com"]')).toHaveCount(1);
  const formats = footer.getByRole('button', { name: 'Formats & privacy' });
  const dialog = page.getByRole('dialog', { name: 'Formats & privacy' });
  await formats.focus();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Import PDF, JPG/JPEG, PNG and WebP.', { exact: false })).toBeVisible();
  await expect(dialog.getByText('Recovery is off by default.', { exact: false })).toBeVisible();
  const close = dialog.getByRole('button', { name: 'Close', exact: true });
  await expect(close).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(formats).toBeFocused();
  await page.keyboard.press('Enter');
  await close.click();
  await expect(dialog).toBeHidden();
  await expect(formats).toBeFocused();
});

test('the page advertises a decodable same-origin app icon', async ({ page }) => {
  await page.goto('/');
  const iconLink = page.locator('link[rel="icon"]');
  expect(await iconLink.count()).toBe(1);
  const href = await iconLink.getAttribute('href');
  expect(href).toBeTruthy();

  const icon = await page.evaluate(async href => {
    const url = new URL(href!, window.location.href);
    const image = new Image();
    image.src = url.href;
    await image.decode();
    return {
      sameOrigin: url.origin === window.location.origin,
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
  }, href);

  expect(icon).toEqual({ sameOrigin: true, width: 64, height: 64 });
});

test('real PDF previews and edited export preserve order, duplicate pages and source rotation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles([
    await pdfFile('a.pdf', [111, 222], 90), await pdfFile('b.pdf', [333]),
  ]);
  await expectThumbnails(page, 3);
  await page.getByRole('button', { name: 'Select page 1 from a.pdf', exact: true }).click();
  await page.getByRole('button', { name: 'Rotate right', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(4);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(3);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(4);
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(3);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.getByRole('button', { name: 'Move page 4 left', exact: true }).click();
  const output = await exportPdf(page);
  expect(output.getPages().map(p => p.getWidth())).toEqual([111, 111, 333, 222]);
  expect(output.getPages().map(p => p.getRotation().angle)).toEqual([180, 180, 0, 90]);
  await expect(page.getByText('PDF ready to download.', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('selection controls support touch-friendly toggles, Shift ranges, all/none and preview preservation', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('select.pdf', [110, 220, 330, 440, 550]));
  await expectThumbnails(page, 5);
  for (const badge of await page.locator('.num').all()) {
    await badge.evaluate(node => node.scrollIntoView({ block: 'center' }));
    expect(await badge.evaluate(node => {
      const rect = node.getBoundingClientRect();
      const topmost = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return topmost === node || node.contains(topmost);
    })).toBe(true);
  }
  await expect(page.locator('.head .sub')).toHaveText('5 pages');
  const selectionStatus = page.getByRole('status', { name: 'Selected pages', exact: true });
  await expect(selectionStatus).toHaveText('0 of 5 selected');

  await page.getByRole('checkbox', { name: 'Add page 1 from select.pdf to selection', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Add page 3 from select.pdf to selection', exact: true }).check();
  await expect(selectionStatus).toHaveText('2 of 5 selected');
  await expect(page.locator('article.selected')).toHaveCount(2);
  await page.getByRole('button', { name: 'Preview page 2 from select.pdf', exact: true }).click();
  await page.getByRole('dialog', { name: 'Page preview', exact: true }).getByRole('button', { name: 'Close preview', exact: true }).click();
  await expect(selectionStatus).toHaveText('2 of 5 selected');

  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await page.getByRole('button', { name: 'Select page 2 from select.pdf', exact: true }).click();
  await page.getByRole('button', { name: 'Select page 4 from select.pdf', exact: true }).click({ modifiers: ['Shift'] });
  await expect(selectionStatus).toHaveText('3 of 5 selected');
  await page.getByRole('button', { name: 'Select page 1 from select.pdf', exact: true }).click({ modifiers: ['Control', 'Shift'] });
  await expect(selectionStatus).toHaveText('4 of 5 selected');
  await expect(page.locator('article').nth(4)).not.toHaveClass(/selected/);

  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  await expect(selectionStatus).toHaveText('5 of 5 selected');
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await expect(selectionStatus).toHaveText('0 of 5 selected');
});

test('multi-page edit tools target exactly the selected pages and deletion is undoable', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('edit-selection.pdf', [110, 220, 330, 440, 550]));
  await expectThumbnails(page, 5);
  await page.getByRole('checkbox', { name: 'Add page 2 from edit-selection.pdf to selection', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Add page 4 from edit-selection.pdf to selection', exact: true }).check();
  await page.getByRole('button', { name: 'Rotate right', exact: true }).click();
  await expect(page.locator('article').nth(1).locator('.meta')).toContainText('90°');
  await expect(page.locator('article').nth(3).locator('.meta')).toContainText('90°');
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(7);
  await expect(page.locator('article.selected')).toHaveCount(2);
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(5);
  await expect(page.locator('article.selected')).toHaveCount(0);
  const deletedOutput = await exportPdf(page);
  expect(deletedOutput.getPages().map(outputPage => outputPage.getWidth())).toEqual([110, 220, 330, 440, 550]);
  expect(deletedOutput.getPages().map(outputPage => outputPage.getRotation().angle)).toEqual([0, 90, 0, 90, 0]);

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(7);
  await expect(page.locator('article.selected')).toHaveCount(2);
});

test('selected export follows workspace order and leaves all-pages export unchanged', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('sparse.pdf', [110, 220, 330, 440, 550]));
  await expectThumbnails(page, 5);
  await expect(page.getByRole('button', { name: /^Download selected pages/ })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Add page 2 from sparse.pdf to selection', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Add page 5 from sparse.pdf to selection', exact: true }).check();
  await page.getByRole('button', { name: 'Move page 5 left', exact: true }).click();
  await page.getByRole('button', { name: 'Move page 4 left', exact: true }).click();
  await page.getByRole('button', { name: 'Move page 3 left', exact: true }).click();

  await page.getByRole('combobox', { name: 'Pages to download' }).selectOption('selected');
  const selected = await downloadPdf(page, 'Download selected pages (2)');
  expect(selected.download.suggestedFilename()).toBe('quack-honk-selected-pages.pdf');
  expect(selected.pdf.getPages().map(outputPage => outputPage.getWidth())).toEqual([550, 220]);
  await expect(page.locator('article')).toHaveCount(5);
  await expect(page.locator('article.selected')).toHaveCount(2);

  await page.getByRole('combobox', { name: 'Pages to download' }).selectOption('all');
  const allPages = await exportPdf(page);
  expect(allPages.getPages().map(outputPage => outputPage.getWidth())).toEqual([110, 550, 220, 330, 440]);
});

test('preview, primary download and save shortcut share the subset and never widen an empty selection', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('scope.pdf', [100, 200, 300]));
  await page.getByRole('checkbox', { name: 'Add page 2 from scope.pdf to selection' }).check();
  const scope = page.getByRole('combobox', { name: 'Pages to download' });
  await scope.selectOption('selected');
  const preview = page.getByRole('button', { name: 'Preview export' });
  await preview.click();
  const dialog = page.getByRole('dialog', { name: 'Export preview' });
  await expect(dialog.getByText('Output page 1 / 1')).toBeVisible();
  await expect(dialog.getByRole('img')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  const subset = await downloadPdf(page, 'Download selected pages (1)');
  expect(subset.pdf.getPages().map(p => p.getWidth())).toEqual([200]);

  await preview.focus();
  const keyboardDownload = page.waitForEvent('download');
  await page.keyboard.press('Control+s');
  const file = await keyboardDownload;
  expect((await PDFDocument.load(await readFile((await file.path())!))).getPages().map(p => p.getWidth())).toEqual([200]);
  await page.getByRole('button', { name: 'Deselect all' }).click();
  await expect(scope).toHaveValue('selected');
  await expect(preview).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Download selected pages (0)' })).toBeDisabled();
  await expect(page.getByText('Select at least one page, or choose All pages to download the whole document.')).toBeVisible();
  await scope.selectOption('all');
  expect((await exportPdf(page)).getPageCount()).toBe(3);
});

test('selected export preserves duplicates, mixed sources and additive rotations', async ({ page }) => {
  await page.goto('/');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 40; canvas.height = 50;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#b94d30'; context.fillRect(0, 0, 40, 50);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.locator('input[type=file]').setInputFiles([
    await pdfFile('mixed.pdf', [111, 222], 90),
    { name: 'picture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
  ]);
  await expectThumbnails(page, 3);
  await page.getByRole('checkbox', { name: 'Add page 2 from mixed.pdf to selection', exact: true }).check();
  await page.getByRole('button', { name: 'Rotate right', exact: true }).click();
  await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Add page 4 from picture.png to selection', exact: true }).check();
  await page.getByRole('button', { name: 'Rotate right', exact: true }).click();
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Add page 4 from picture.png to selection', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Add page 3 from mixed.pdf to selection', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Add page 2 from mixed.pdf to selection', exact: true }).check();

  await page.getByRole('combobox', { name: 'Pages to download' }).selectOption('selected');
  const selected = await downloadPdf(page, 'Download selected pages (3)');
  expect(selected.pdf.getPages().map(outputPage => outputPage.getWidth())).toEqual([222, 222, 40]);
  expect(selected.pdf.getPages().map(outputPage => outputPage.getRotation().angle)).toEqual([180, 180, 90]);
  await expect(page.locator('article.selected')).toHaveCount(3);
  await expect(page.locator('article')).toHaveCount(4);
});

test('selected export progress and cancellation use only the submitted pages', async ({ page }) => {
  const pageCount = 30;
  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  await page.route(/\/assets\/PdfExport\.worker-.*\.js$/, async route => {
    await new Promise(resolve => setTimeout(resolve, 1_000));
    await route.continue();
  });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile(
    'selected-progress.pdf', Array.from({ length: pageCount }, (_, index) => 200 + index),
  ));
  await expect(page.locator('article')).toHaveCount(pageCount, { timeout: renderTimeout });
  await page.getByRole('checkbox', { name: 'Add page 1 from selected-progress.pdf to selection', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Add page 30 from selected-progress.pdf to selection', exact: true }).check();
  await page.getByRole('combobox', { name: 'Pages to download' }).selectOption('selected');
  await page.getByRole('button', { name: 'Download selected pages (2)', exact: true }).click();
  await expect(page.getByText('Creating page 0 of 2…', { exact: true })).toBeVisible();
  await expect(page.getByRole('progressbar', { name: 'Creating PDF' })).toHaveAttribute('max', '2');
  await page.getByRole('button', { name: 'Cancel export', exact: true }).click();

  await expect(page.getByText('Export cancelled. Your workspace is still here.', { exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Selected pages', exact: true })).toHaveText('2 of 30 selected');
  await expect(page.getByRole('button', { name: 'Download selected pages (2)', exact: true })).toBeEnabled();
  await page.waitForTimeout(500);
  expect(downloads).toBe(0);
});

test('selected export failure preserves the selection and permits a clean retry', async ({ page }) => {
  const workerAsset = /\/assets\/PdfExport\.worker-.*\.js$/;
  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  await page.route(workerAsset, route => route.abort());
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('selected-retry.pdf', [111, 222, 333]));
  await expectThumbnails(page, 3);
  await page.getByRole('checkbox', { name: 'Add page 2 from selected-retry.pdf to selection', exact: true }).check();
  await page.getByRole('combobox', { name: 'Pages to download' }).selectOption('selected');
  await page.getByRole('button', { name: 'Download selected pages (1)', exact: true }).click();

  await expect(page.getByRole('alert')).toHaveText('We couldn’t create the PDF. Your workspace is still here.');
  await expect(page.locator('article')).toHaveCount(3);
  await expect(page.locator('article.selected')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Download selected pages (1)', exact: true })).toBeEnabled();
  expect(downloads).toBe(0);

  await page.unroute(workerAsset);
  const retried = await downloadPdf(page, 'Download selected pages (1)');
  expect(retried.download.suggestedFilename()).toBe('quack-honk-selected-pages.pdf');
  expect(retried.pdf.getPages().map(outputPage => outputPage.getWidth())).toEqual([222]);
  await expect(page.getByRole('status', { name: 'Selected pages', exact: true })).toHaveText('1 of 3 selected');
  expect(downloads).toBe(1);
});

test('full-page preview preserves selection while navigating and restores focus on Escape', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile(
    'inspect.pdf', Array.from({ length: 12 }, (_, index) => 180 + index * 10),
  ));
  await expectThumbnails(page, 12);
  await page.getByRole('button', { name: 'Select page 1 from inspect.pdf', exact: true }).click();
  await page.getByRole('button', { name: 'Select page 3 from inspect.pdf', exact: true }).click({ modifiers: ['Control'] });
  const opener = page.getByRole('button', { name: 'Preview page 2 from inspect.pdf', exact: true });
  await opener.scrollIntoViewIfNeeded();
  const scrollBefore = await page.evaluate(() => window.scrollY);
  await opener.click();

  const dialog = page.getByRole('dialog', { name: 'Page preview', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Page 2 / 12', { exact: true })).toBeVisible();
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await expect(page.locator('article.selected')).toHaveCount(2);
  await expect(page.locator('article').nth(0)).toHaveClass(/selected/);
  await expect(page.locator('article').nth(2)).toHaveClass(/selected/);

  await page.keyboard.press('ArrowRight');
  await expect(dialog.getByText('Page 3 / 12', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Previous page', exact: true }).click();
  await expect(dialog.getByText('Page 2 / 12', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore);
  await expect(page.locator('article.selected')).toHaveCount(2);
});

test('full-page preview enforces zoom limits and rotates only the viewed page', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('rotated-preview.pdf', [200, 300, 400], 90));
  await expectThumbnails(page, 3);
  await page.getByRole('button', { name: 'Select page 1 from rotated-preview.pdf', exact: true }).click();
  await page.getByRole('button', { name: 'Select page 3 from rotated-preview.pdf', exact: true }).click({ modifiers: ['Control'] });
  await page.getByRole('button', { name: 'Preview page 2 from rotated-preview.pdf', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Page preview', exact: true });
  const image = dialog.getByRole('img', { name: 'Preview of page 2 from rotated-preview.pdf', exact: true });
  await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && node.naturalWidth > 260)).toBe(true);
  await expect(dialog.getByText('100%', { exact: true })).toBeVisible();

  const zoomOut = dialog.getByRole('button', { name: 'Zoom out', exact: true });
  await zoomOut.click();
  await zoomOut.click();
  await expect(dialog.getByText('50%', { exact: true })).toBeVisible();
  await expect(zoomOut).toBeDisabled();
  const zoomIn = dialog.getByRole('button', { name: 'Zoom in', exact: true });
  for (let i = 0; i < 6; i += 1) await zoomIn.click();
  await expect(dialog.getByText('200%', { exact: true })).toBeVisible();
  await expect(zoomIn).toBeDisabled();
  await dialog.getByRole('button', { name: 'Fit page', exact: true }).click();
  await expect(dialog.getByText('100%', { exact: true })).toBeVisible();

  await dialog.getByRole('button', { name: 'Rotate previewed page right', exact: true }).click();
  await expect(dialog.getByText('Page 2 / 3', { exact: true })).toBeVisible();
  await dialog.getByRole('button', { name: 'Close preview', exact: true }).click();
  await expect(page.locator('article.selected')).toHaveCount(2);
  await expect(page.locator('article').nth(0).locator('.meta')).not.toContainText('90°');
  await expect(page.locator('article').nth(1).locator('.meta')).toContainText('90°');
  await expect(page.locator('article').nth(2).locator('.meta')).not.toContainText('90°');

  const output = await exportPdf(page);
  expect(output.getPages().map(outputPage => outputPage.getRotation().angle)).toEqual([90, 180, 90]);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('article').nth(1).locator('.meta')).not.toContainText('90°');
});

test('full-page preview discards stale renders during rapid navigation and repeated close', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('rapid.pdf', [300, 700, 1_100, 1_500]));
  await expectThumbnails(page, 4);
  await page.evaluate(() => {
    const originalCreate = URL.createObjectURL.bind(URL);
    const originalRevoke = URL.revokeObjectURL.bind(URL);
    (window as unknown as { previewUrlCounts: { created: number; revoked: number } }).previewUrlCounts = { created: 0, revoked: 0 };
    URL.createObjectURL = blob => {
      (window as unknown as { previewUrlCounts: { created: number; revoked: number } }).previewUrlCounts.created += 1;
      return originalCreate(blob);
    };
    URL.revokeObjectURL = url => {
      (window as unknown as { previewUrlCounts: { created: number; revoked: number } }).previewUrlCounts.revoked += 1;
      originalRevoke(url);
    };
  });
  const opener = page.getByRole('button', { name: 'Preview page 1 from rapid.pdf', exact: true });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await opener.click();
    const dialog = page.getByRole('dialog', { name: 'Page preview', exact: true });
    await dialog.getByRole('button', { name: 'Next page', exact: true }).click();
    await dialog.getByRole('button', { name: 'Next page', exact: true }).click();
    await dialog.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await dialog.getByRole('button', { name: 'Close preview', exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expect(opener).toBeFocused();
  }
  await opener.click();
  const settledDialog = page.getByRole('dialog', { name: 'Page preview', exact: true });
  await expect(settledDialog.getByRole('img', { name: 'Preview of page 1 from rapid.pdf', exact: true })).toBeVisible();
  await settledDialog.getByRole('button', { name: 'Close preview', exact: true }).click();
  await expect(settledDialog).not.toBeVisible();
  expect(errors).toEqual([]);
  await expect.poll(() => page.evaluate(() => {
    const counts = (window as unknown as { previewUrlCounts: { created: number; revoked: number } }).previewUrlCounts;
    return counts.created > 0 && counts.revoked === counts.created;
  }), { message: 'preview object URLs should all be revoked after React effect cleanup' }).toBe(true);
  const urlCounts = await page.evaluate(
    () => (window as unknown as { previewUrlCounts: { created: number; revoked: number } }).previewUrlCounts,
  );
  expect(urlCounts.created).toBeGreaterThan(0);
  expect(urlCounts.revoked, JSON.stringify(urlCounts)).toBe(urlCounts.created);
});

test('zoomed preview keeps arrow keys available for horizontal scrolling', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('wide.pdf', [2_000, 2_100]));
  await expectThumbnails(page, 2);
  await page.getByRole('button', { name: 'Preview page 1 from wide.pdf', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Page preview', exact: true });
  const image = dialog.getByRole('img', { name: 'Preview of page 1 from wide.pdf', exact: true });
  await expect(image).toBeVisible();
  for (let i = 0; i < 4; i += 1) await dialog.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(dialog.getByText('200%', { exact: true })).toBeVisible();
  const viewport = dialog.getByLabel('Scrollable page preview', { exact: true });
  await expect.poll(() => viewport.evaluate(node => node.scrollWidth > node.clientWidth)).toBe(true);
  await viewport.focus();
  await page.keyboard.press('ArrowRight');

  await expect(dialog.getByText('Page 1 / 2', { exact: true })).toBeVisible();
  await expect.poll(() => viewport.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
});

test('full-page preview reports render failure and retries without losing navigation', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('retry.pdf', [300, 400]));
  await expectThumbnails(page, 2);
  await page.evaluate(() => {
    const canvasPrototype = HTMLCanvasElement.prototype as HTMLCanvasElement & {
      previewOriginalToBlob?: HTMLCanvasElement['toBlob'];
    };
    canvasPrototype.previewOriginalToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback) { callback(null); };
  });
  await page.getByRole('button', { name: 'Preview page 1 from retry.pdf', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Page preview', exact: true });
  await expect(dialog.getByRole('alert')).toContainText('We couldn’t render this page.');
  await dialog.getByRole('button', { name: 'Next page', exact: true }).click();
  await expect(dialog.getByText('Page 2 / 2', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('alert')).toContainText('We couldn’t render this page.');
  await page.evaluate(() => {
    const canvasPrototype = HTMLCanvasElement.prototype as HTMLCanvasElement & {
      previewOriginalToBlob?: HTMLCanvasElement['toBlob'];
    };
    HTMLCanvasElement.prototype.toBlob = canvasPrototype.previewOriginalToBlob!;
  });
  await dialog.getByRole('button', { name: 'Retry preview', exact: true }).click();
  await expect(dialog.getByRole('img', { name: 'Preview of page 2 from retry.pdf', exact: true })).toBeVisible();
});

test('long export reports progress and can be cancelled without losing the workspace', async ({ page }) => {
  const pageCount = 30;
  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  await page.route(/\/assets\/PdfExport\.worker-.*\.js$/, async route => {
    await new Promise(resolve => setTimeout(resolve, 1_000));
    await route.continue();
  });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile(
    'large-synthetic.pdf',
    Array.from({ length: pageCount }, (_, index) => 200 + (index % 100)),
  ));
  await expect(page.locator('article')).toHaveCount(pageCount, { timeout: renderTimeout });

  await page.getByRole('button', { name: `Download all pages (${pageCount})`, exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Creating PDF' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel export' }).click();

  await expect(page.getByText('Export cancelled. Your workspace is still here.', { exact: true })).toBeVisible();
  await expect(page.locator('article')).toHaveCount(pageCount);
  await expect(page.getByRole('button', { name: `Download all pages (${pageCount})`, exact: true })).toBeEnabled();
  await page.waitForTimeout(500);
  expect(downloads).toBe(0);
});

test('paper bounds follow landscape, source rotation, workspace rotation, crop and undo', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles([
    await pdfFile('wide.pdf', [800, 200]), await pdfFile('native-rotation.pdf', [200], 90),
  ]);
  await expectThumbnails(page, 3);
  const paper = async (index: number, ratio: number) => {
    const card = page.locator('article').nth(index);
    await expect(card.locator('.meta')).toContainText(ratio > 1 ? 'Landscape' : 'Portrait');
    // Rotation replaces the image asynchronously. Read both rectangles from
    // the stable button in one browser task, after its current image decodes.
    await expect.poll(() => card.locator('.page-thumbnail').evaluate(button => {
      const img = button.querySelector('img');
      if (!img?.complete || !img.naturalWidth) return 0;
      const sheet = img.getBoundingClientRect();
      const stage = button.getBoundingClientRect();
      if (sheet.left < stage.left || sheet.right > stage.right || sheet.top < stage.top || sheet.bottom > stage.bottom) return 0;
      return sheet.width / sheet.height;
    })).toBeCloseTo(ratio, 2);
  };
  await paper(0, 2);
  await paper(1, 0.5);
  await paper(2, 2);
  await page.locator('.page-thumbnail').nth(2).click();
  await page.getByRole('button', { name: 'Rotate right' }).click();
  await paper(2, 0.5);
  await page.getByRole('button', { name: 'Undo' }).click();
  await paper(2, 2);
  await page.getByRole('button', { name: 'Crop', exact: true }).click();
  await page.getByLabel('Left (%)', { exact: true }).fill('75');
  await page.getByRole('button', { name: 'Apply to 1 pages' }).click();
  await paper(2, 0.5);
  await page.getByRole('button', { name: 'ไทย' }).click();
  await expect(page.locator('article .meta').first()).toContainText('แนวนอน');
});

test('desktop keeps export beside the pages while editing, with a compact jump to settings at high zoom', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile('desk.pdf', Array(30).fill(600)));
  const save = page.getByRole('region', { name: 'Save PDF' });
  const grid = page.getByRole('region', { name: 'Document pages' });
  const download = save.getByRole('button', { name: 'Download all pages (30)' });
  await expect(download).toBeInViewport({ ratio: 1 });
  const pages = (await grid.boundingBox())!;
  expect((await save.boundingBox())!.x).toBeGreaterThan(pages.x + pages.width);
  await page.locator('article').last().locator('.page-thumbnail').click();
  await expect(page.getByRole('button', { name: 'Rotate right' })).toBeInViewport();
  await expect(download).toBeInViewport({ ratio: 1 });
  await save.getByText('Page numbers · Off').click();
  await save.getByLabel('Add page numbers').check();
  await save.getByLabel('Starting value', { exact: true }).fill('7');
  await expect(download).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
  const jump = page.getByRole('link', { name: 'Save PDF', exact: true });
  await jump.focus();
  await jump.press('Enter');
  await expect(save.locator('#export-pages')).toBeFocused();
  await expect(save.locator('#export-pages')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await save.getByRole('link', { name: 'Back to pages' }).click();
  await expect(page.getByRole('heading', { name: 'Your document' })).toBeInViewport();
});

test('large page grids defer off-screen thumbnails while keeping every page editable', async ({ page }) => {
  const pageCount = 100;
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles(await pdfFile(
    'many-pages.pdf',
    Array.from({ length: pageCount }, (_, index) => 200 + index),
  ));
  await expect(page.locator('article')).toHaveCount(pageCount, { timeout: renderTimeout });
  await expect(page.locator('article .page-thumbnail img').first()).toBeVisible({ timeout: renderTimeout });
  await page.waitForTimeout(500);
  expect(await page.locator('article .page-thumbnail img').count()).toBeLessThan(50);

  const lastCard = page.locator('article').last();
  await lastCard.scrollIntoViewIfNeeded();
  await expect(lastCard.locator('.page-thumbnail img')).toBeVisible({ timeout: renderTimeout });
  await page.getByRole('button', { name: 'Select page 100 from many-pages.pdf', exact: true }).click();
  await expect(page.locator('article.selected')).toHaveAttribute('aria-label', 'Page 100 from many-pages.pdf');
  await page.getByRole('button', { name: 'Move page 100 left', exact: true }).click();
  await expect(page.locator('article.selected')).toHaveAttribute('aria-label', 'Page 99 from many-pages.pdf');
});

test('mixes PNG, JPEG, WebP and PDF without non-static network requests', async ({ page, baseURL }) => {
  if (!baseURL) throw new Error('The network privacy check requires a configured base URL');
  const expectedOrigin = new URL(baseURL).origin;
  const violations: string[] = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if (url.origin !== expectedOrigin || request.method() !== 'GET' || url.search ||
        !(url.pathname === '/' || url.pathname === '/app-icon.svg' ||
          url.pathname.startsWith('/assets/') || url.pathname.startsWith('/mascots/'))) {
      violations.push(`${request.method()} ${url.pathname}`);
    }
    if (request.url().includes('private-fixture') || request.postData()) violations.push('Unexpected payload or filename');
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const pictures = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 40; canvas.height = 50;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ff0000'; ctx.fillRect(0, 0, 40, 50);
    return ['image/png', 'image/jpeg', 'image/webp'].map(type => ({ type, data: canvas.toDataURL(type).split(',')[1] }));
  });
  const files = [await pdfFile('private-fixture.pdf', [111]), ...pictures.map((p, i) => ({
    name: `private-fixture-${i}.${['png', 'jpg', 'webp'][i]}`,
    mimeType: p.type, buffer: Buffer.from(p.data, 'base64'),
  }))];
  await page.locator('input[type=file]').setInputFiles(files);
  await expectThumbnails(page, 4);
  for (let index = 0; index < files.length; index += 1) {
    await page.getByRole('button', { name: `Preview page ${index + 1} from ${files[index].name}`, exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Page preview', exact: true });
    const image = dialog.getByRole('img', { name: `Preview of page ${index + 1} from ${files[index].name}`, exact: true });
    await expect.poll(() => image.evaluate((node: HTMLImageElement) => node.complete && Math.max(node.naturalWidth, node.naturalHeight) > 500)).toBe(true);
    await dialog.getByRole('button', { name: 'Close preview', exact: true }).click();
  }
  const output = await exportPdf(page);
  expect(output.getPages().map(p => [p.getWidth(), p.getHeight()])).toEqual([[111, 400], [40, 50], [40, 50], [40, 50]]);
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test('can undo deleting the final page and import the same file again', async ({ page }) => {
  await page.goto('/');
  const file = await pdfFile('single.pdf', [123]);
  await page.locator('input[type=file]').setInputFiles(file);
  await expectThumbnails(page, 1);
  await page.locator('article .page-thumbnail').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('article')).toHaveCount(1);
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.locator('article')).toHaveCount(2);
});

test('reports invalid input and allows recovery', async ({ page }) => {
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: 'broken.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') });
  await expect(page.getByRole('alert')).toContainText('We couldn’t open this PDF.');
  await expect(page.getByRole('button', { name: 'Choose files', exact: true })).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles(await pdfFile('valid.pdf', [222]));
  await expectThumbnails(page, 1);
});

test('mobile viewport has no horizontal overflow and supports non-drag editing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Choose files', exact: true })).toBeInViewport();
  await expect(page.getByText('PDF · JPG / JPEG · PNG · WebP', { exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const brandLink = page.getByRole('link', { name: 'A Quack & Honk tool (opens in a new tab)', exact: true });
  await brandLink.scrollIntoViewIfNeeded();
  await expect(brandLink).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.locator('input[type=file]').setInputFiles(await pdfFile('mobile.pdf', [111, 222]));
  await expectThumbnails(page, 2);
  const measureToolbar = () => page.locator('.toolbar').evaluate(toolbar => {
    const controls = [...toolbar.querySelectorAll('button, output')].map(control => control.getBoundingClientRect()).filter(box => box.height > 0);
    return { height: toolbar.getBoundingClientRect().height, rows: new Set(controls.map(box => box.top)).size,
      minControlHeight: Math.min(...controls.map(box => box.height)) };
  });
  const initial = await measureToolbar();
  expect(initial.rows).toBe(2);
  expect(initial.height).toBeLessThanOrEqual(120);
  expect(initial.minControlHeight).toBeGreaterThanOrEqual(42);
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeHidden();
  await expect(page.getByText('Tap a page to select it. Use the checkboxes to select several pages.')).toBeVisible();
  const firstSelection = page.getByRole('checkbox', { name: 'Add page 1 from mobile.pdf to selection', exact: true });
  await page.getByRole('button', { name: 'Drag page 1 to reorder', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(firstSelection).toBeFocused();
  expect(await firstSelection.evaluate(input => {
    const toolbar = document.querySelector('.toolbar');
    if (!toolbar) return false;
    const inputRect = input.getBoundingClientRect();
    const toolbarRect = toolbar.getBoundingClientRect();
    return inputRect.top >= toolbarRect.bottom + 8 &&
      document.elementFromPoint(inputRect.left + inputRect.width / 2, inputRect.top + inputRect.height / 2) === input;
  })).toBe(true);
  await page.keyboard.press('Space');
  const active = await measureToolbar();
  expect(active.rows).toBe(4);
  expect(active.height).toBeLessThanOrEqual(220);
  expect(active.minControlHeight).toBeGreaterThanOrEqual(42);
  await expect(page.getByRole('button', { name: 'Delete', exact: true })).toBeEnabled();
  await page.getByRole('checkbox', { name: 'Add page 2 from mobile.pdf to selection', exact: true }).check();
  await expect(page.getByRole('status', { name: 'Selected pages', exact: true })).toHaveText('2 of 2 selected');
  await page.getByRole('button', { name: 'Deselect all', exact: true }).click();
  await page.getByRole('button', { name: 'Preview page 1 from mobile.pdf', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Page preview', exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Close preview', exact: true })).toBeInViewport();
  const viewport = dialog.getByLabel('Scrollable page preview', { exact: true });
  await viewport.focus();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Close preview', exact: true })).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(viewport).toBeFocused();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Close preview', exact: true }).click();
  await page.getByRole('button', { name: 'Move page 2 left', exact: true }).click();
  const output = await exportPdf(page);
  expect(output.getPages().map(p => p.getWidth())).toEqual([222, 111]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
