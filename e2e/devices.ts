import { type Browser, expect, type Page } from '@playwright/test';

export async function twoDevices(
  browser: Browser,
  prepareReceiver?: (page: Page) => Promise<unknown>,
  prepareSender?: (page: Page) => Promise<unknown>,
) {
  const senderContext = await browser.newContext();
  const receiverContext = await browser.newContext({ acceptDownloads: true });
  const sender = await senderContext.newPage();
  const receiver = await receiverContext.newPage();
  await prepareReceiver?.(receiver);
  await prepareSender?.(sender);

  const problems: string[] = [];
  for (const page of [sender, receiver]) {
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (m) => {
      if (/Content.Security.Policy/i.test(m.text())) problems.push(m.text());
    });
  }

  await start(sender, 'Laptop');
  await openItem(sender, 'Devices', 'Add a device');
  const code = await sender.getByTestId('room-code').innerText();
  await join(receiver, 'Phone', code);
  await expect(sender.getByText('Connected directly')).toBeVisible({ timeout: 20_000 });
  await expect(receiver.getByText('Connected directly')).toBeVisible();

  return {
    sender,
    receiver,
    code,
    problems,
    close: async () => {
      await senderContext.close();
      await receiverContext.close();
    },
  };
}

/** Opens the start page and skips the boot. */
export async function start(page: Page, name: string) {
  await page.addInitScript((value) => {
    if (!localStorage.getItem('localsync-name')) localStorage.setItem('localsync-name', value);
  }, name);
  await page.goto('/');
  const boot = page.getByTestId('boot');
  await expect(page.locator('#root > *').first()).toBeAttached();
  // The short boot for reduced motion can end by itself before the click arrives.
  await expect(async () => {
    if ((await boot.count()) > 0) await boot.click({ timeout: 500 });
    await expect(boot).toHaveCount(0, { timeout: 500 });
  }).toPass();
}

export async function join(page: Page, name: string, code: string) {
  await start(page, name);
  await openItem(page, 'Devices', 'Enter a room code');
  await page.getByRole('textbox', { name: 'Room code' }).fill(code.toLowerCase());
  await page.getByRole('button', { name: 'Join' }).click();
}

/** The open panel. The menu behind it stays on the page, so buttons need this. */
export const panel = (page: Page) => page.getByRole('dialog');

/** The items of the category that is selected. */
export const items = (page: Page) => page.getByRole('main').getByRole('listitem');

export async function openCategory(page: Page, name: string) {
  await expect(panel(page)).toHaveCount(0);
  const button = page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${name}( \\d+)?$`) });
  // The first and the last category can be outside a small screen, but one step brings them in.
  await expect(async () => {
    const { x, width } = (await button.boundingBox()) ?? { x: 0, width: 0 };
    const right = page.viewportSize()?.width ?? 0;
    if (x < 0) await page.keyboard.press('ArrowLeft');
    if (x + width > right) await page.keyboard.press('ArrowRight');
    await expect(button).toBeInViewport({ ratio: 0.9, timeout: 300 });
  }).toPass();
  await button.click();
  // Until the menu has moved, the items of the category before are still on the screen.
  const lists = page.getByRole('main').getByRole('list');
  await expect(lists).toHaveCount(1);
  await expect(lists).toHaveAccessibleName(name);
}

export async function openItem(page: Page, category: string, title: string) {
  await openCategory(page, category);
  const button = items(page).filter({ hasText: title }).first().getByRole('button');
  // Items below the edge of the screen come up when the selection moves down.
  let key = 'Home';
  await expect(async () => {
    try {
      await expect(button).toBeVisible({ timeout: 800 });
    } catch (error) {
      await page.keyboard.press(key);
      key = 'ArrowDown';
      throw error;
    }
  }).toPass();
  await button.click();
  await expect(panel(page)).toBeVisible();
}

/** Leaves the room, which is asked first while a device is connected. */
export async function disconnect(page: Page, other: string) {
  await openItem(page, 'Devices', other);
  await page.getByRole('button', { name: 'Disconnect' }).click();
  await page.getByRole('button', { name: 'Leave', exact: true }).click();
}

type Files = Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0];

export async function sendFiles(page: Page, files: Files, to = 'Phone') {
  await page.getByLabel('Files to send').setInputFiles(files);
  await panel(page).getByRole('checkbox', { name: to }).check();
  await panel(page).getByRole('button', { name: 'Send', exact: true }).click();
}

/** Kills the receiver's connection once, after it has received some data. */
export function dropConnectionOnce(mode: string) {
  const Native = window.RTCPeerConnection;
  let dropped = false;
  window.RTCPeerConnection = class extends Native {
    constructor(config?: RTCConfiguration) {
      super(config);
      this.addEventListener('datachannel', ({ channel }) => {
        let messages = 0;
        channel.addEventListener('message', () => {
          messages += 1;
          if (dropped || messages < 100) return;
          dropped = true;
          document.documentElement.dataset.dropped = mode;
          if (mode === 'channel') channel.close();
          else {
            this.close();
            this.dispatchEvent(new Event('connectionstatechange'));
          }
        });
      });
    }
  };
}
