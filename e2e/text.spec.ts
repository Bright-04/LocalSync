import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';
import { openItem, panel, twoDevices } from './devices.ts';

async function sendText(page: Page, text: string, type?: string) {
  await openItem(page, 'Send', 'Text or code');
  await page.getByLabel('Text', { exact: true }).fill(text);
  if (type) await page.getByLabel('Type').selectOption({ label: type });
  await panel(page).getByRole('button', { name: 'Send', exact: true }).click();
}

const openText = (page: Page) =>
  page.getByTestId('card').getByRole('button', { name: 'Open' }).click();

/** Uses real key presses, because Firefox ignores data on scripted paste events. */
async function copyAndPaste(page: Page, text: string) {
  await openItem(page, 'Send', 'Text or code');
  await page.getByLabel('Text', { exact: true }).fill(text);
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.press('ControlOrMeta+C');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+V');
}

const pasteFile = (page: Page, name: string) =>
  page.evaluate((file) => {
    const data = new DataTransfer();
    data.items.add(new File(['pixels'], file, { type: 'image/png' }));
    document.body.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    );
  }, name);

test('shares code exactly, coloured, without accepting first', async ({ browser }) => {
  const { sender, receiver, problems, close } = await twoDevices(browser);
  const code = 'def hi():\n\treturn "é 😀"   \n\n\n# <b>end</b>\n';
  await sendText(sender, code, 'Python');

  await openText(receiver);
  const shown = receiver.getByTestId('text');
  await expect(shown.locator('.hljs-keyword').first()).toHaveText('def');
  expect(await shown.evaluate((el) => el.textContent)).toBe(code);
  await expect(sender.getByText('Delivered · To Phone')).toBeVisible();

  const download = receiver.waitForEvent('download');
  await receiver.getByRole('button', { name: 'Save as file' }).click();
  expect((await download).suggestedFilename()).toBe('text.py');
  expect(await readFile(await (await download).path(), 'utf8')).toBe(code);
  expect(problems).toEqual([]);
  await close();
});

test('never runs received text, and links only web addresses', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  const text =
    '<img src=x onerror="document.title=\'owned\'"> javascript:alert(1) see https://example.com/a?b=1.';
  await sendText(sender, text, 'HTML / XML');
  await expect(receiver.getByTestId('card')).toContainText('<img src=x');
  await expect(receiver.getByTestId('card').locator('img')).toHaveCount(0);
  await openText(receiver);
  await expect(receiver.getByTestId('text')).toHaveText(text);
  await expect(receiver.getByTestId('text').locator('img, a')).toHaveCount(0);
  await receiver.keyboard.press('Escape');

  await sendText(sender, text);
  await openText(receiver);
  await expect(receiver.getByTestId('text')).toHaveText(text);
  await expect(receiver.getByTestId('text').locator('img')).toHaveCount(0);
  const links = receiver.getByTestId('text').locator('a');
  await expect(links).toHaveCount(1);
  await expect(links).toHaveAttribute('href', 'https://example.com/a?b=1');
  await expect(links).toHaveAttribute('rel', 'noopener noreferrer');
  expect(await receiver.title()).toBe('LocalSync');
  await close();
});

test('pasting shows the content first, then sends it', async ({ browser, browserName }) => {
  const { sender, receiver, close } = await twoDevices(browser);

  await copyAndPaste(sender, 'pasted words');
  await expect(sender.getByLabel('Text', { exact: true })).toHaveValue('pasted words');
  await expect(receiver.getByText('pasted words')).toHaveCount(0);
  await panel(sender).getByRole('button', { name: 'Send', exact: true }).click();
  await openText(receiver);
  await expect(receiver.getByTestId('text')).toHaveText('pasted words');

  if (browserName === 'firefox') return close();
  await pasteFile(sender, 'shot.png');
  await expect(sender.getByText('shot.png')).toBeVisible();
  await panel(sender).getByRole('button', { name: 'Send', exact: true }).click();
  // A file still needs consent.
  await expect(receiver.getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
  await close();
});

test('copies received text and refuses text that is too long', async ({ browser, browserName }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  await sendText(sender, 'x'.repeat(1024 * 1024 + 1));
  await expect(sender.getByText('This text is over 1 MB')).toBeVisible();
  await sender.getByRole('button', { name: 'Cancel' }).click();

  await sendText(receiver, 'back at you');
  await expect(sender.getByTestId('card')).toContainText('back at you');
  if (browserName === 'chromium') {
    await sender.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await sender.getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(sender.getByRole('button', { name: 'Copied' })).toBeVisible();
    await openItem(sender, 'Send', 'Text or code');
    await sender.getByRole('button', { name: 'Paste' }).click();
    await expect(sender.getByLabel('Text', { exact: true })).toHaveValue('back at you');
  }
  await close();
});
