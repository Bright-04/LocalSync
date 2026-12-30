import { expect, type Page, test } from '@playwright/test';
import { items, openCategory, openItem, panel, sendFiles, start, twoDevices } from './devices.ts';

const file = { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') };

// The other tests ask for less movement, which is quicker. These see everything.
test.use({ contextOptions: { reducedMotion: 'no-preference' } });

const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent ?? '');

test('starts by itself, and not again after a reload', async ({ page }) => {
  // A slow computer can finish loading after the boot has ended.
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.getByTestId('boot')).toBeVisible();
  await expect(page.getByTestId('boot')).toHaveCount(0, { timeout: 6000 });
  await expect(page.getByText('Show a QR code to scan')).toBeVisible();

  await page.reload();
  await expect(page.getByText('Show a QR code to scan')).toBeVisible();
  await expect(page.getByTestId('boot')).toHaveCount(0);
});

test('works with the keyboard alone', async ({ page }) => {
  // A slow computer can finish loading after the boot has ended.
  await page.goto('/', { waitUntil: 'commit' });
  await expect(page.getByTestId('boot')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('boot')).toHaveCount(0);
  await expect.poll(() => focused(page)).toContain('Add a device');

  await page.keyboard.press('ArrowDown');
  await expect.poll(() => focused(page)).toContain('Enter a room code');
  await page.keyboard.press('Enter');
  await page.keyboard.type('nope');
  await page.keyboard.press('Enter');
  await expect(page.getByText('A room code has 6 letters and numbers.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect.poll(() => focused(page)).toContain('Enter a room code');

  for (let i = 0; i < 4; i += 1) await page.keyboard.press('ArrowRight');
  await expect.poll(() => focused(page)).toContain('System Update');
  for (let i = 0; i < 3; i += 1) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await page.getByLabel("This device's name").fill('Sofa');
  await page.keyboard.press('Enter');
  await expect(items(page).filter({ hasText: "This device's name" })).toContainText('Sofa');
  await page.reload();
  await openCategory(page, 'Settings');
  await expect(items(page).filter({ hasText: "This device's name" })).toContainText('Sofa');
});

test('Enter opens the selected item, even before the focus has followed', async ({ page }) => {
  await start(page, 'Laptop');
  await openCategory(page, 'Settings');
  await expect.poll(() => focused(page)).toContain('System Update');
  await page.evaluate(async () => {
    for (const key of ['ArrowDown', 'Enter']) {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
      // As between real keys, but sooner than the next frame.
      await new Promise<void>(queueMicrotask);
    }
  });
  await expect(page.getByRole('dialog', { name: 'Trophies' })).toBeVisible();
});

test('Enter on a card answers the card', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  await sendFiles(sender, file);
  await receiver.getByRole('button', { name: 'Accept', exact: true }).press('Enter');
  await expect(sender.getByText('Delivered and verified')).toBeVisible();
  await expect(panel(receiver)).toHaveCount(0);
  await close();
});

test('Back closes a panel before it leaves the page', async ({ page }) => {
  await start(page, 'Laptop');
  await openItem(page, 'Settings', 'Trophies');
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByText('0 of 4')).toBeVisible();

  // A room is a place of its own. Its panel closes first, and then Back leaves it.
  await openItem(page, 'Devices', 'Add a device');
  await expect(page.getByTestId('room-code')).toBeVisible();
  await page.goBack();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByText('Waiting for another device to join.')).toBeVisible();
  await page.goBack();
  await expect(page.getByText('Show a QR code to scan')).toBeVisible();
});

const sizes = [
  [375, 720],
  [780, 360],
  [1440, 820],
  [320, 420],
  [768, 1000],
  [2200, 900],
  [320, 256],
] as const;

for (const [width, height] of sizes) {
  test(`fits a screen of ${width} x ${height} without scrolling the page`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await start(page, 'Laptop');
    for (const [category, title, last] of [
      ['Devices', 'Enter a room code', 'Join'],
      ['Settings', 'System Update', 'Splendid'],
    ] as const) {
      await openItem(page, category, title);
      const button = panel(page).getByRole('button', { name: last });
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ ratio: 0.99 });
      const overflow = await page.evaluate(() => {
        scrollTo(100, 100);
        const inPanel = document.querySelector('.panel-body') as HTMLElement;
        return [scrollX, scrollY, inPanel.scrollWidth - inPanel.clientWidth];
      });
      expect(overflow).toEqual([0, 0, 0]);
      await page.keyboard.press('Escape');
      await expect(panel(page)).toHaveCount(0);
      const row = items(page).filter({ hasText: title }).getByRole('button');
      await expect(row).toBeInViewport({ ratio: 0.9 });
      expect((await row.boundingBox())?.height).toBeGreaterThanOrEqual(43.9);
    }
  });
}

test('keeps still when the system asks for less movement', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByTestId('boot')).toHaveCount(0, { timeout: 2500 });
  await page.keyboard.press('ArrowRight');
  await expect(items(page).filter({ hasText: 'Files' })).toBeVisible();
  const picture = () =>
    page.locator('canvas').evaluate((canvas) => (canvas as HTMLCanvasElement).toDataURL());
  const before = await picture();
  await page.waitForTimeout(500);
  expect((await picture()) === before).toBe(true);
  await context.close();
});

test('asks before it leaves a connected device', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  await openItem(sender, 'Devices', 'Phone');
  await sender.getByRole('button', { name: 'Disconnect' }).click();
  await expect(panel(sender)).toContainText('Phone will be disconnected.');
  await sender.getByRole('button', { name: 'Stay' }).click();
  await expect(sender.getByText('Connected directly')).toBeVisible();

  // A link needs a room of its own, so it says what it stops.
  await openItem(sender, 'Share link', 'Create a link');
  await expect(panel(sender)).toContainText('Phone will be disconnected.');
  await sender.keyboard.press('Escape');

  // A typed text is not lost when the other device leaves.
  await openItem(sender, 'Send', 'Text or code');
  await sender.getByLabel('Text', { exact: true }).fill('half a thought');
  await receiver.close();
  await expect(sender.getByText('No device connected')).toBeVisible({ timeout: 30_000 });
  await expect(sender.getByLabel('Text', { exact: true })).toHaveValue('half a thought');
  await close();
});

test('incoming files can be answered whatever is open', async ({ browser }) => {
  const { sender, receiver, code, close } = await twoDevices(browser);
  const accept = receiver.getByTestId('card').getByRole('button', { name: 'Accept' });

  // A question in the middle of the screen.
  await openItem(receiver, 'Settings', 'System Update');
  await sendFiles(sender, file);
  await accept.click();
  await expect(sender.getByText('Delivered and verified')).toBeVisible();
  await receiver.keyboard.press('Escape');

  // The boot, which ends for it.
  await openItem(receiver, 'Devices', 'Laptop');
  await receiver.keyboard.press('Escape');
  await openCategory(receiver, 'Settings');
  const restart = items(receiver).filter({ hasText: 'Turn off and on again' });
  await restart.getByRole('button').click();
  await expect(receiver.getByTestId('boot')).toBeVisible();
  await sendFiles(sender, { ...file, name: 'b.txt' });
  await expect(receiver.getByTestId('boot')).toHaveCount(0, { timeout: 2500 });
  await accept.click();
  await expect(receiver.getByText('Received and verified')).toHaveCount(2);

  // The same item stays selected when another one appears above it.
  await items(receiver).filter({ hasText: 'a.txt' }).getByRole('button').click();
  await receiver.keyboard.press('Escape');
  await expect.poll(() => focused(receiver)).toContain('a.txt');
  await sendFiles(sender, { ...file, name: 'c.txt' });
  await receiver.getByTestId('card').getByRole('button', { name: 'Decline' }).click();
  await expect(items(receiver)).toHaveCount(3);
  await expect(receiver.locator('[data-selected]')).toContainText('a.txt');
  expect(code).toHaveLength(6);
  await close();
});

test('sends to the device that was opened', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  await openItem(sender, 'Devices', 'Phone');
  const chooser = sender.waitForEvent('filechooser');
  await sender.getByRole('button', { name: 'Send files' }).click();
  await (await chooser).setFiles(file);
  await expect(panel(sender).getByRole('checkbox', { name: 'Phone' })).toBeChecked();
  await panel(sender).getByRole('button', { name: 'Send', exact: true }).click();
  await expect(receiver.getByTestId('card')).toContainText('a.txt');
  await close();
});

test('a guest sees only what a link needs', async ({ page }) => {
  await page.goto(`/#get-ABCDEF-${'0'.repeat(16)}-${'A'.repeat(26)}`);
  await expect(page.getByText('This link has ended')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('boot')).toHaveCount(0);
  await expect(page.getByRole('main').locator('.category')).toHaveText(['Downloads', 'Settings']);
  await page.getByRole('button', { name: 'Back to start' }).click();
  await expect(page.getByText('Show a QR code to scan')).toBeVisible();
});

test('selects what was sent last, and gives it the focus', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  for (const name of ['first.txt', 'second.txt', 'third.txt']) {
    await sendFiles(sender, { ...file, name });
    await expect(sender.locator('[data-lane=activity] [data-selected]')).toContainText(name);
    await expect.poll(() => focused(sender)).toContain(name);
    await receiver.getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(sender.getByText('Delivered and verified').first()).toBeVisible();
  }
  await close();
});
