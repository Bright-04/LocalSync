import { expect, type Page, test } from '@playwright/test';
import { join, sendFiles, twoDevices } from './devices.ts';

const file = { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') };
const verified = (page: Page) => page.getByText('Verified', { exact: true });

async function openVerify(page: Page, other: string) {
  await page.getByRole('button', { name: `Verify ${other}` }).click();
  await expect(page.getByTestId('match-code')).toHaveText(/^\d{3} \d{3}$/);
  return page.getByTestId('match-code').innerText();
}

async function verifyBoth(sender: Page, receiver: Page) {
  expect(await openVerify(sender, 'Phone')).toBe(await openVerify(receiver, 'Laptop'));
  for (const page of [sender, receiver]) {
    await page.getByRole('button', { name: 'They match' }).click();
    await expect(verified(page)).toBeVisible();
  }
}

test('recognises a verified device after a reload and in a new room', async ({ browser }) => {
  const { sender, receiver, problems, close } = await twoDevices(browser);
  await verifyBoth(sender, receiver);
  await receiver.reload();
  await expect(verified(receiver)).toBeVisible({ timeout: 20_000 });
  await expect(verified(sender)).toBeVisible({ timeout: 20_000 });

  // Meet again without any code: each presses Connect on the start page.
  await sender.getByRole('link', { name: 'LocalSync' }).click();
  await receiver.getByRole('link', { name: 'LocalSync' }).click();
  await sender.getByRole('link', { name: 'Connect to Phone' }).click();
  await receiver.getByRole('link', { name: 'Connect to Laptop' }).click();
  await expect(verified(sender)).toBeVisible({ timeout: 20_000 });
  await expect(verified(receiver)).toBeVisible();
  await expect(sender.getByTestId('room-code')).toHaveCount(0);

  await receiver.getByRole('button', { name: 'Forget device' }).click();
  await expect(verified(receiver)).toHaveCount(0);
  await receiver.getByRole('link', { name: 'LocalSync' }).click();
  await expect(receiver.getByRole('button', { name: 'Create a room' })).toBeVisible();
  await expect(receiver.getByRole('link', { name: 'Connect to Laptop' })).toHaveCount(0);
  expect(problems).toEqual([]);
  await close();
});

test('accepts files without asking only where it was turned on', async ({ browser }) => {
  const { sender, receiver, code, close } = await twoDevices(browser);
  await verifyBoth(sender, receiver);

  await sendFiles(sender, file);
  await expect(receiver.getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
  await receiver.getByRole('button', { name: 'Decline' }).click();

  await receiver.getByLabel('Accept files without asking').check();
  const download = receiver.waitForEvent('download');
  await sendFiles(sender, file);
  expect((await download).suggestedFilename()).toBe('a.txt');

  // A stranger who copies the trusted name still has to ask.
  const context = await browser.newContext();
  const stranger = await context.newPage();
  await join(stranger, 'Laptop', code);
  await expect(stranger.getByText('Connected directly')).toHaveCount(2, { timeout: 20_000 });
  await expect(verified(receiver)).toHaveCount(1);
  await sendFiles(stranger, file);
  await expect(receiver.getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
  await context.close();
  await close();
});

test('cuts the connection when the numbers differ', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  await openVerify(sender, 'Phone');
  await sender.getByRole('button', { name: 'Different' }).click();
  await expect(sender.getByText('The numbers did not match.')).toBeVisible();
  await expect(sender.getByRole('button', { name: 'Send files' })).toBeDisabled();
  await receiver.reload();
  await sender.waitForTimeout(3000);
  await expect(sender.getByText('The numbers did not match.')).toBeVisible();
  await close();
});

test('a room with a PIN lets in only those who know it', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  await host.goto('/');
  await host.getByLabel('Ask for a PIN to join').check();
  await host.getByLabel('PIN for the new room').fill('4821');
  await host.getByRole('button', { name: 'Create a room' }).click();
  const code = await host.getByTestId('room-code').innerText();
  await expect(host.getByText('4821')).toBeVisible();

  const guest = await (await browser.newContext()).newPage();
  await join(guest, 'Guest', code);
  await guest.getByLabel('PIN', { exact: true }).fill('1111');
  await guest.getByRole('button', { name: 'Join' }).click();
  await expect(guest.getByText('That PIN is wrong.')).toBeVisible();
  await expect(host.getByText('Guest')).toHaveCount(0);
  await guest.getByLabel('PIN', { exact: true }).fill('4821');
  await guest.getByRole('button', { name: 'Join' }).click();
  await expect(guest.getByText('Connected directly')).toBeVisible({ timeout: 20_000 });
  await guest.reload();
  await expect(guest.getByText('Connected directly')).toBeVisible({ timeout: 20_000 });
  await guest.context().close();
  await host.context().close();
});
