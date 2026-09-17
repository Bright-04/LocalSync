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

  await sender.goto('/');
  await sender.getByLabel("This device's name").fill('Laptop');
  await sender.getByRole('button', { name: 'Create a room' }).click();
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

export async function join(page: Page, name: string, code: string) {
  await page.goto('/');
  await page.getByLabel("This device's name").fill(name);
  await page.getByLabel('Or join with a code').fill(code.toLowerCase());
  await page.getByRole('button', { name: 'Join' }).click();
}

type Files = Parameters<ReturnType<Page['getByLabel']>['setInputFiles']>[0];

export async function sendFiles(page: Page, files: Files) {
  await page.getByLabel('Files for Phone').setInputFiles(files);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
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
