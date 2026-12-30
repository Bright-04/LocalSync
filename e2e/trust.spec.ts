import { expect, type Page, test } from '@playwright/test';
import {
  disconnect,
  items,
  join,
  openItem,
  panel,
  sendFiles,
  start,
  twoDevices,
} from './devices.ts';

const file = { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') };
const verified = (page: Page) => page.getByText('Connected directly, verified');

async function openVerify(page: Page, other: string) {
  await openItem(page, 'Devices', other);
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

  // Meet again without any code: each chooses the other in the list.
  await disconnect(sender, 'Phone');
  await disconnect(receiver, 'Laptop');
  await openItem(sender, 'Devices', 'Phone');
  await expect(panel(sender).getByText('Choose this device there too.')).toBeVisible();
  await openItem(receiver, 'Devices', 'Laptop');
  await expect(verified(sender)).toBeVisible({ timeout: 20_000 });
  await expect(verified(receiver)).toBeVisible();
  await expect(items(sender)).toHaveCount(3);

  await openItem(receiver, 'Devices', 'Laptop');
  await receiver.getByRole('button', { name: 'Forget device' }).click();
  await expect(receiver.getByRole('button', { name: 'Verify Laptop' })).toBeVisible();
  await receiver.keyboard.press('Escape');
  await expect(verified(receiver)).toHaveCount(0);
  await disconnect(receiver, 'Laptop');
  await expect(items(receiver)).toHaveCount(2);
  expect(problems).toEqual([]);
  await close();
});

test('accepts files without asking only where it was turned on', async ({ browser }) => {
  const { sender, receiver, code, close } = await twoDevices(browser);
  await verifyBoth(sender, receiver);

  await sendFiles(sender, file);
  await expect(receiver.getByRole('button', { name: 'Accept', exact: true })).toBeVisible();
  await receiver.getByRole('button', { name: 'Decline' }).click();

  await openItem(receiver, 'Devices', 'Laptop');
  await receiver.getByLabel('Accept files without asking').check();
  await receiver.keyboard.press('Escape');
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
  await openItem(sender, 'Devices', 'Phone');
  await expect(sender.getByRole('button', { name: 'Send files' })).toBeDisabled();
  await sender.keyboard.press('Escape');
  await receiver.reload();
  await sender.waitForTimeout(3000);
  await expect(sender.getByText('The numbers did not match.')).toBeVisible();
  await close();
});

test('a room with a PIN lets in only those who know it', async ({ browser }) => {
  const host = await (await browser.newContext()).newPage();
  await start(host, 'Host');
  await openItem(host, 'Devices', 'Add a device');
  await host.getByRole('button', { name: 'Use a PIN' }).click();
  await host.getByLabel('PIN for the new room').fill('4821');
  await host.getByRole('button', { name: 'Use it' }).click();
  await expect(host.getByText('PIN: 4821')).toBeVisible();
  const code = await host.getByTestId('room-code').innerText();

  const guest = await (await browser.newContext()).newPage();
  await join(guest, 'Guest', code);
  await guest.getByLabel('PIN', { exact: true }).fill('1111');
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(guest.getByText('That PIN is wrong.')).toBeVisible();
  await expect(host.getByText('Guest')).toHaveCount(0);
  await guest.getByLabel('PIN', { exact: true }).fill('4821');
  await guest.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(guest.getByText('Connected directly')).toBeVisible({ timeout: 20_000 });
  await guest.reload();
  await expect(guest.getByText('Connected directly')).toBeVisible({ timeout: 20_000 });
  await guest.context().close();
  await host.context().close();
});
