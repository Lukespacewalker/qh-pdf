import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { createPdfToolkit } from 'pdfstudio';
import { passwordPdf } from './helpers/passwordPdf';

const importTimeout = 15_000;

test('protected import retries, cancels safely, and exports a password-protected PDF without external requests', async ({ page, baseURL }) => {
  if (!baseURL) throw new Error('A base URL is required');
  const violations: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    const url = new URL(request.url());
    if (!['http:', 'https:'].includes(url.protocol)) return;
    if (url.origin !== new URL(baseURL).origin || request.method() !== 'GET' || url.search || request.postData() ||
        !(url.pathname === '/' || url.pathname === '/app-icon.svg' ||
          url.pathname.startsWith('/assets/') || url.pathname.startsWith('/mascots/'))) violations.push(url.pathname);
  });
  const file = await passwordPdf();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles(file);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByLabel('PDF password', { exact: true }).fill('wrong');
  await page.getByRole('button', { name: 'Unlock PDF' }).click();
  await expect(page.getByRole('alert')).toContainText('didn’t open');
  await page.getByLabel('PDF password', { exact: true }).fill('fixture-secret');
  await page.getByRole('button', { name: 'Unlock PDF' }).click();
  await expect(page.locator('article')).toHaveCount(2, { timeout: importTimeout });
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByRole('button', { name: 'Cancel import' }).click();
  await expect(page.locator('article')).toHaveCount(2);
  await page.locator('article .page-thumbnail').first().click();
  await page.getByRole('button', { name: 'Rotate right' }).click();
  await page.getByRole('button', { name: 'Move page 2 left' }).click();
  await page.getByLabel('Set a password to open the PDF').check();
  const newPassword = 'ทดสอบ 🔐 secure';
  await page.getByLabel('New PDF password', { exact: true }).fill(newPassword);
  await page.getByLabel('Confirm password', { exact: true }).fill('different');
  await page.getByRole('button', { name: 'Download all pages (2)', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('do not match');
  await page.getByLabel('Confirm password', { exact: true }).fill(newPassword);
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download all pages (2)', exact: true }).click();
  const download = await pending;
  const bytes = await readFile((await download.path())!);
  const toolkit = await createPdfToolkit();
  await expect(toolkit.unlock(bytes, { password: 'wrong' })).rejects.toThrow();
  const decoded = await toolkit.unlock(bytes, { password: newPassword });
  const pdf = await PDFDocument.load(decoded);
  expect(pdf.getPages().map(p => [p.getWidth(), p.getRotation().angle])).toEqual([[222, 90], [111, 180]]);
  await expect(page.getByLabel('New PDF password', { exact: true })).toHaveValue('');
  expect(violations).toEqual([]);
  expect(errors).toEqual([]);
});

test('recovery stores encrypted originals and asks for their password again after reload', async ({ page }) => {
  const file = await passwordPdf();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByLabel('PDF password', { exact: true }).fill('fixture-secret');
  await page.getByRole('button', { name: 'Unlock PDF' }).click();
  await expect(page.locator('article')).toHaveCount(2, { timeout: importTimeout });
  await page.getByLabel('Remember work on this device').check();
  await expect(page.getByTestId('recovery-status')).toHaveText('Saved on this device');
  const stored = await page.evaluate(async () => new Promise<{ fields: string[]; bytes: number[] }>((resolve, reject) => {
    const request = indexedDB.open('qh-pdf-recovery', 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const transaction = db.transaction('workspaces', 'readonly');
      const value = transaction.objectStore('workspaces').get('current');
      transaction.oncomplete = () => {
        const doc = value.result.snapshot.documents[0];
        resolve({ fields: Object.keys(doc).sort(), bytes: Array.from(new Uint8Array(doc.bytes)) });
        db.close();
      };
    };
  }));
  expect(stored.fields).toEqual(['bytes', 'fileName', 'id', 'mimeType']);
  expect(Buffer.from(stored.bytes)).toEqual(file.buffer);
  await page.reload();
  await page.getByRole('button', { name: 'Restore saved work' }).click();
  await expect(page.getByLabel('PDF password', { exact: true })).toHaveValue('');
  await page.getByLabel('PDF password', { exact: true }).fill('fixture-secret');
  await page.getByRole('button', { name: 'Unlock PDF' }).click();
  await expect(page.locator('article')).toHaveCount(2, { timeout: importTimeout });
  await expect(page.getByLabel('Set a password to open the PDF')).not.toBeChecked();
});

test('undoing removal of all pages retains scope and password requirement with cleared password fields', async ({ page }) => {
  await page.goto('/');
  const pdf = await PDFDocument.create();
  pdf.addPage([111, 300]);
  pdf.addPage([222, 300]);
  await page.locator('input[type=file]').setInputFiles({ name: 'undo.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await page.getByRole('button', { name: 'Select all', exact: true }).click();
  const scope = page.getByRole('combobox', { name: 'Pages to download' });
  await scope.selectOption('selected');
  const protect = page.getByLabel('Set a password to open the PDF');
  await protect.check();
  const password = page.getByLabel('New PDF password', { exact: true });
  await password.fill('synthetic');
  await page.getByLabel('Confirm password').fill('synthetic');
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(scope).toHaveValue('selected');
  await expect(protect).toBeChecked();
  await expect(password).toHaveValue('');
  await page.getByRole('button', { name: 'Download selected pages (2)' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a password to protect this download.');
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(password).toBeFocused();
});

test('selected pages reuse password validation and create an encrypted subset', async ({ page }) => {
  const file = await passwordPdf();
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeEnabled();
  await page.locator('input[type=file]').setInputFiles(file);
  await page.getByLabel('PDF password', { exact: true }).fill('fixture-secret');
  await page.getByRole('button', { name: 'Unlock PDF' }).click();
  await expect(page.locator('article')).toHaveCount(2, { timeout: importTimeout });
  await page.getByRole('checkbox', { name: 'Add page 2 from synthetic-private.pdf to selection', exact: true }).check();
  await page.getByLabel('Set a password to open the PDF').check();
  await page.getByRole('combobox', { name: 'Pages to download' }).selectOption('selected');
  const selectedPassword = 'subset 🔐';
  await page.getByLabel('New PDF password', { exact: true }).fill(selectedPassword);
  await page.getByLabel('Confirm password', { exact: true }).fill('different');
  await page.getByRole('button', { name: 'Download selected pages (1)', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('do not match');
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Confirm password', { exact: true })).toBeFocused();
  await page.getByLabel('Confirm password', { exact: true }).fill(selectedPassword);

  await expect(page.getByText('Password is set', { exact: true })).toBeVisible();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download selected pages (1)', exact: true }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe('quack-honk-selected-pages.pdf');
  await expect(page.locator('.save-complete')).toContainText('This PDF was created with an opening password.');
  const bytes = await readFile((await download.path())!);
  const toolkit = await createPdfToolkit();
  await expect(toolkit.unlock(bytes, { password: 'wrong' })).rejects.toThrow();
  const decoded = await toolkit.unlock(bytes, { password: selectedPassword });
  const pdf = await PDFDocument.load(decoded);
  expect(pdf.getPages().map(outputPage => [outputPage.getWidth(), outputPage.getRotation().angle]))
    .toEqual([[222, 90]]);
  await expect(page.locator('article')).toHaveCount(2);
  await expect(page.locator('article.selected')).toHaveCount(1);
  await expect(page.getByLabel('New PDF password', { exact: true })).toHaveValue('');

  // The next download uses the new choice as soon as protection is turned off.
  await page.getByLabel('Set a password to open the PDF').uncheck();
  await expect(page.getByText('Your next download will open without a password, even if an original file had one.')).toBeVisible();
  await expect(page.locator('.save-complete')).toHaveCount(0);
  const nextDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download selected pages (1)', exact: true }).click();
  const unprotected = await PDFDocument.load(await readFile((await (await nextDownload).path())!));
  expect(unprotected.isEncrypted).toBe(false);
  expect(unprotected.getPages().map(p => p.getWidth())).toEqual([222]);
  await expect(page.locator('.save-complete')).toContainText('PDF ready to download.');
  await expect(page.locator('.save-complete')).not.toContainText('opening password');
});
