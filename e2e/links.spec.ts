import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { openCategory, openItem, sendFiles, start } from './devices.ts';

const photo = randomBytes(2 * 1024 * 1024 + 7);
const accept = (page: Page) => page.getByRole('button', { name: 'Accept', exact: true });

/** Puts what the page copies where a test can read it. */
function keepCopied() {
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (text: string) => {
        document.documentElement.dataset.copied = text;
      },
    },
  });
}

async function share(browser: Browser, { ask = false } = {}) {
  const context = await browser.newContext();
  const host = await context.newPage();
  await host.addInitScript(keepCopied);
  await start(host, 'Laptop');
  await openItem(host, 'Share link', 'Create a link');
  await host
    .getByLabel('More files')
    .setInputFiles({ name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo });
  await host.getByLabel('Text (optional)').fill('hello from the link');
  if (ask) await host.getByLabel('Ask me before each download').check();
  await host.getByRole('button', { name: 'Create link' }).click();
  await host.getByRole('button', { name: 'Copy link' }).click();
  const copied = host.locator('html[data-copied]');
  const url = (await copied.getAttribute('data-copied')) ?? '';
  expect(url).toMatch(/#get-\w{6}-[0-9a-f]{16}-\w{26}$/);
  return { host, url, context };
}

async function open(browser: Browser, url: string) {
  const context = await browser.newContext({ acceptDownloads: true });
  const guest = await context.newPage();
  await guest.goto(url);
  return { guest, context };
}

async function expectPhoto(guest: Page) {
  await expect(accept(guest)).toBeVisible({ timeout: 20_000 });
  const download = guest.waitForEvent('download');
  await accept(guest).click();
  expect((await readFile(await (await download).path())).equals(photo)).toBe(true);
}

test('gives files and text to everyone with the link', async ({ browser }) => {
  const { host, url, context } = await share(browser);
  const guests = await Promise.all([open(browser, url), open(browser, url)]);
  for (const { guest } of guests) {
    await expectPhoto(guest);
    await expect(guest.getByTestId('card')).toContainText('hello from the link');
  }
  await host.keyboard.press('Escape');
  await openCategory(host, 'Activity');
  await expect(host.getByText('Delivered and verified')).toHaveCount(2);

  // After a reload the guest can download again, and the host sends once.
  const [first] = guests;
  await first?.guest.reload();
  await expectPhoto(first?.guest as Page);
  await expect(host.getByText('Delivered and verified')).toHaveCount(3);

  await context.close();
  for (const guest of guests) await guest.context.close();
});

test('gives nothing without the secret in the link', async ({ browser }) => {
  const { host, url, context } = await share(browser);
  const letter = url.endsWith('A') ? 'B' : 'A';
  const wrong = await open(browser, url.slice(0, -1) + letter);
  await expect(wrong.guest.getByText('This link is not complete')).toBeVisible({ timeout: 20_000 });

  // Someone who guessed the room code enters it on the start page.
  const code = /#get-(\w+)/.exec(url)?.[1];
  const stranger = await open(browser, `/#${code}`);
  await expect(stranger.guest.getByText('Connected directly').first()).toBeVisible({
    timeout: 20_000,
  });
  const evil = { name: 'evil.txt', mimeType: 'text/plain', buffer: Buffer.from('x') };
  await sendFiles(stranger.guest, evil, 'Laptop');
  await expect(stranger.guest.getByText('Declined')).toBeVisible();

  await host.keyboard.press('Escape');
  await openCategory(host, 'Activity');
  await expect(host.getByText('Nothing here yet')).toBeVisible();
  for (const { guest } of [wrong, stranger]) {
    await expect(guest.getByText('hello from the link')).toHaveCount(0);
    await expect(accept(guest)).toHaveCount(0);
  }
  await wrong.context.close();
  await stranger.context.close();
  await context.close();
});

test('asks before each download when told to', async ({ browser }) => {
  const { host, url, context } = await share(browser, { ask: true });
  const { guest, context: guestContext } = await open(browser, url);
  await expect(guest.getByText('Waiting for Laptop')).toBeVisible({ timeout: 20_000 });
  await host.getByRole('button', { name: /^Refuse/ }).click();
  await expect(guest.getByText('Laptop refused.')).toBeVisible();
  await expect(accept(guest)).toHaveCount(0);

  await guest.reload();
  await host.getByRole('button', { name: /^Allow/ }).click({ timeout: 20_000 });
  await expectPhoto(guest);
  await guestContext.close();
  await context.close();
});

test('says so when the sender is gone or the link is cut off', async ({ browser }) => {
  const { url, context } = await share(browser);
  await context.close();
  const { guest, context: guestContext } = await open(browser, url);
  await expect(guest.getByText('The sender is away')).toBeVisible({ timeout: 20_000 });
  await guest.goto('about:blank');
  await guest.goto(url.slice(0, -4));
  await expect(guest.getByText('This link is not complete')).toBeVisible();
  await guestContext.close();
});
