import { createHash, randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { twoDevices } from './devices.ts';

const MB = 1024 * 1024;
const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');

/** Kills the receiver's connection once, after it has received some data. */
function dropConnectionOnce(mode: 'channel' | 'link') {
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

test('sends several files, including an empty one', async ({ browser }) => {
  const { sender, receiver, problems, close } = await twoDevices(browser);
  const photo = randomBytes(3 * MB + 11);
  await sender.getByLabel('Files for Phone').setInputFiles([
    { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: photo },
    { name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) },
  ]);

  const downloads: Record<string, string> = {};
  receiver.on('download', async (d) => {
    downloads[d.suggestedFilename()] = sha(await readFile(await d.path()));
  });
  await receiver.getByRole('button', { name: 'Accept all 2' }).click();

  await expect(sender.getByText('Delivered and verified')).toHaveCount(2);
  await expect(receiver.getByText('Received and verified')).toHaveCount(2);
  await expect
    .poll(() => downloads)
    .toEqual({ 'photo.jpg': sha(photo), 'empty.txt': sha(Buffer.alloc(0)) });

  await receiver.getByRole('button', { name: 'Clear finished' }).click();
  await expect(receiver.getByText('photo.jpg')).toHaveCount(0);
  expect(problems).toEqual([]);
  await close();
});

for (const mode of ['channel', 'link'] as const) {
  test(`resumes after losing the ${mode}`, async ({ browser }, info) => {
    const { sender, receiver, close } = await twoDevices(browser, (page) =>
      page.addInitScript(dropConnectionOnce, mode),
    );
    const data = randomBytes(24 * MB);
    const path = info.outputPath('video.mp4');
    await writeFile(path, data);
    await sender.getByLabel('Files for Phone').setInputFiles(path);

    const download = receiver.waitForEvent('download');
    // One click only: resuming must not ask the person again.
    await receiver.getByRole('button', { name: 'Accept', exact: true }).click();
    expect(sha(await readFile(await (await download).path()))).toBe(sha(data));
    await expect(sender.getByText('Delivered and verified')).toBeVisible();
    await expect(receiver.locator('html')).toHaveAttribute('data-dropped', mode);
    await close();
  });
}

test('declining and cancelling reach the other device', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  const file = (name: string) => ({ name, mimeType: 'text/plain', buffer: Buffer.from('hi') });

  await sender.getByLabel('Files for Phone').setInputFiles(file('a.txt'));
  await receiver.getByRole('button', { name: 'Decline' }).click();
  await expect(sender.getByText('Declined')).toBeVisible();

  await sender.getByLabel('Files for Phone').setInputFiles(file('b.txt'));
  await expect(receiver.getByRole('button', { name: 'Decline' })).toBeVisible();
  await sender.getByRole('button', { name: 'Cancel' }).click();
  await expect(receiver.getByText('Cancelled by the other device.')).toBeVisible();
  await close();
});

test('offers again after the receiver reloads', async ({ browser }) => {
  const { sender, receiver, close } = await twoDevices(browser);
  await sender
    .getByLabel('Files for Phone')
    .setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await expect(receiver.getByRole('button', { name: 'Decline' })).toBeVisible();
  await receiver.reload();
  await receiver.getByRole('button', { name: 'Accept', exact: true }).click({ timeout: 30_000 });
  await expect(sender.getByText('Delivered and verified')).toBeVisible();
  await close();
});

test('explains a room that does not exist', async ({ page }) => {
  await page.goto('/#ZZZZZZ');
  await expect(page.getByText('This room does not exist')).toBeVisible();
});
